/**
 * GIN-BookmarkSync v002 Background Service Worker (Manifest V3)
 * Handles bookmark change tracking, Master push, Slave auto-pull, and GitHub Device Flow.
 */

const FILE_PATH = "bookmarks.json";
const DEFAULT_REPO = "GIN-Bookmarks";
const DEFAULT_CLIENT_ID = "Ov23lilk6djhKA9mfAsK";
const ALARM_NAME = "gin_bookmark_sync_alarm";
const UPDATE_CHECK_URL = "https://api.github.com/repos/GinCz/GIN-BookmarkSync/releases/latest";

let isSyncing = false;
let devicePollActive = false;

// --- UTF-8 Safe Base64 Helpers ---
function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUtf8(b64) {
  const clean = b64.replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

// --- Storage Helpers ---
async function getState() {
  return chrome.storage.local.get({
    mode: "unset",
    token: "",
    username: "",
    repoName: DEFAULT_REPO,
    dirty: false,
    lastSyncedSha: "",
    lastSyncTime: "",
    lastError: "",
    pendingUserCode: "",
    updateAvailable: "",
    updateUrl: "",
    lastUpdateCheck: 0,
  });
}

async function setState(patch) {
  await chrome.storage.local.set(patch);
  await updateBadge();
}

// --- Badge Indicator ---
async function updateBadge() {
  const state = await getState();
  if (!state.token || state.mode === "unset") {
    await chrome.action.setBadgeText({ text: "?" });
    await chrome.action.setBadgeBackgroundColor({ color: "#64748B" });
    await chrome.action.setBadgeTextColor({ color: "#FFFFFF" });
    return;
  }

  if (state.mode === "master" && state.dirty) {
    await chrome.action.setBadgeText({ text: "!" });
    await chrome.action.setBadgeBackgroundColor({ color: "#F59E0B" });
    await chrome.action.setBadgeTextColor({ color: "#111827" });
  } else {
    await chrome.action.setBadgeText({ text: "✓" });
    await chrome.action.setBadgeBackgroundColor({ color: "#10B981" });
    await chrome.action.setBadgeTextColor({ color: "#FFFFFF" });
  }
}

// --- Bookmark Serialization ---
function serializeNode(node) {
  if (node.url) {
    return { t: node.title || "", u: node.url };
  }
  return {
    t: node.title || "",
    c: (node.children || []).map(serializeNode),
  };
}

async function exportBookmarksTree() {
  const tree = await chrome.bookmarks.getTree();
  const root = tree[0];
  const children = root.children || [];
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    bar: children[0] ? (children[0].children || []).map(serializeNode) : [],
    other: children[1] ? (children[1].children || []).map(serializeNode) : [],
    mobile: children[2] ? (children[2].children || []).map(serializeNode) : [],
  };
}

async function clearFolderChildren(folderId) {
  const children = await chrome.bookmarks.getChildren(folderId);
  for (const child of children) {
    await chrome.bookmarks.removeTree(child.id);
  }
}

async function createNodesRecursive(parentId, nodes) {
  for (const item of nodes) {
    if (item.u !== undefined) {
      await chrome.bookmarks.create({
        parentId,
        title: item.t || "",
        url: item.u,
      });
    } else {
      const folder = await chrome.bookmarks.create({
        parentId,
        title: item.t || "Folder",
      });
      if (Array.isArray(item.c) && item.c.length > 0) {
        await createNodesRecursive(folder.id, item.c);
      }
    }
  }
}

async function applyBookmarksTree(payload) {
  const tree = await chrome.bookmarks.getTree();
  const root = tree[0];
  const children = root.children || [];

  const barId = children[0]?.id;
  const otherId = children[1]?.id;
  const mobileId = children[2]?.id;

  if (barId) {
    await clearFolderChildren(barId);
    await createNodesRecursive(barId, payload.bar || []);
  }
  if (otherId) {
    await clearFolderChildren(otherId);
    await createNodesRecursive(otherId, payload.other || []);
  }
  if (mobileId) {
    await clearFolderChildren(mobileId);
    await createNodesRecursive(mobileId, payload.mobile || []);
  } else if (otherId && Array.isArray(payload.mobile) && payload.mobile.length > 0) {
    await createNodesRecursive(otherId, payload.mobile);
  }
}

// --- GitHub API ---
async function githubFetch(url, token, options = {}) {
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    ...(options.headers || {}),
  };
  return fetch(url, { ...options, headers, cache: "no-store" });
}

async function fetchGitHubUser(token) {
  const resp = await githubFetch("https://api.github.com/user", token);
  if (!resp.ok) {
    throw new Error(`GitHub auth error (${resp.status})`);
  }
  return resp.json();
}

async function ensurePrivateRepo(token, username, repoName) {
  const check = await githubFetch(
    `https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}`,
    token
  );
  if (check.ok) return;
  if (check.status !== 404) {
    throw new Error(`Repo check failed (${check.status})`);
  }
  const createResp = await githubFetch("https://api.github.com/user/repos", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: repoName,
      private: true,
      description: "Private bookmark storage for GIN-BookmarkSync",
      auto_init: false,
    }),
  });
  if (!createResp.ok) {
    const err = await createResp.text();
    throw new Error(`Failed to create private repo: ${createResp.status} ${err}`);
  }
}

async function getRemoteFile(token, username, repoName) {
  const url = `https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/contents/${FILE_PATH}?t=${Date.now()}`;
  const resp = await githubFetch(url, token);
  if (resp.status === 404) return null;
  if (!resp.ok) {
    throw new Error(`GitHub read failed (${resp.status})`);
  }
  return resp.json();
}

// --- Sync Operations ---
async function pushBookmarksToServer() {
  if (isSyncing) return { ok: false, error: "Sync already in progress" };
  const state = await getState();
  if (!state.token) return { ok: false, error: "Not signed in to GitHub" };

  isSyncing = true;
  try {
    let username = state.username;
    if (!username) {
      const user = await fetchGitHubUser(state.token);
      username = user.login;
    }
    const repoName = state.repoName || DEFAULT_REPO;
    await ensurePrivateRepo(state.token, username, repoName);

    const existing = await getRemoteFile(state.token, username, repoName);
    const payload = await exportBookmarksTree();
    const jsonText = JSON.stringify(payload, null, 2);
    const contentB64 = utf8ToBase64(jsonText);

    const body = {
      message: `sync: update bookmarks (${new Date().toISOString()})`,
      content: contentB64,
    };
    if (existing?.sha) {
      body.sha = existing.sha;
    }

    const putResp = await githubFetch(
      `https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/contents/${FILE_PATH}`,
      state.token,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );

    if (!putResp.ok) {
      const errText = await putResp.text();
      throw new Error(`GitHub push failed (${putResp.status}): ${errText}`);
    }

    const result = await putResp.json();
    const newSha = result.content?.sha || "";
    const now = new Date().toISOString();

    await setState({
      username,
      repoName,
      dirty: false,
      lastSyncedSha: newSha,
      lastSyncTime: now,
      lastError: "",
    });
    return { ok: true, sha: newSha, updatedAt: now };
  } catch (err) {
    await setState({ lastError: err.message });
    return { ok: false, error: err.message };
  } finally {
    isSyncing = false;
  }
}

async function pullBookmarksFromServer(force = false) {
  if (isSyncing) return { ok: false, error: "Sync already in progress" };
  const state = await getState();
  if (!state.token) return { ok: false, error: "Not signed in to GitHub" };

  isSyncing = true;
  try {
    let username = state.username;
    if (!username) {
      const user = await fetchGitHubUser(state.token);
      username = user.login;
    }
    const repoName = state.repoName || DEFAULT_REPO;
    const remote = await getRemoteFile(state.token, username, repoName);

    if (!remote) {
      await setState({ username, lastError: "На сервере ещё нет файла закладок (bookmarks.json)" });
      return { ok: false, error: "На сервере ещё нет файла закладок (bookmarks.json)" };
    }

    if (!force && !state.dirty && remote.sha === state.lastSyncedSha) {
      await setState({ username, lastError: "" });
      return { ok: true, skipped: true, sha: remote.sha };
    }

    const rawJson = base64ToUtf8(remote.content || "");
    const payload = JSON.parse(rawJson);
    await applyBookmarksTree(payload);

    const now = new Date().toISOString();
    await setState({
      username,
      repoName,
      dirty: false,
      lastSyncedSha: remote.sha,
      lastSyncTime: now,
      lastError: "",
    });
    return { ok: true, skipped: false, sha: remote.sha, updatedAt: now };
  } catch (err) {
    await setState({ lastError: err.message });
    return { ok: false, error: err.message };
  } finally {
    isSyncing = false;
  }
}

// --- Bookmark Listeners ---
async function handleLocalBookmarkChange() {
  if (isSyncing) return;
  const state = await getState();
  if (!state.dirty) {
    await setState({ dirty: true });
  }
}

chrome.bookmarks.onCreated.addListener(handleLocalBookmarkChange);
chrome.bookmarks.onRemoved.addListener(handleLocalBookmarkChange);
chrome.bookmarks.onChanged.addListener(handleLocalBookmarkChange);
chrome.bookmarks.onMoved.addListener(handleLocalBookmarkChange);
chrome.bookmarks.onImportEnded.addListener(handleLocalBookmarkChange);

// --- Startup & Alarm (Slave Auto-Sync + Update Check) ---
function parseVersionNum(verStr) {
  const digits = String(verStr || "").replace(/[^0-9]/g, "");
  return digits ? parseInt(digits, 10) : 0;
}

async function checkForUpdates(force = false) {
  try {
    const state = await getState();
    const now = Date.now();
    if (!force && state.lastUpdateCheck && now - state.lastUpdateCheck < 12 * 3600 * 1000) {
      return;
    }
    const resp = await fetch(UPDATE_CHECK_URL, {
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store",
    });
    if (!resp.ok) return;
    const rel = await resp.json();
    const remoteTag = rel.tag_name || "";
    const currentVer = chrome.runtime.getManifest().version || "0.0.0";
    const remoteNum = parseVersionNum(remoteTag);
    const localNum = parseVersionNum(currentVer);

    let downloadUrl = rel.html_url || "";
    if (Array.isArray(rel.assets)) {
      const cmdAsset = rel.assets.find((a) => String(a.name || "").endsWith(".cmd"));
      if (cmdAsset?.browser_download_url) {
        downloadUrl = cmdAsset.browser_download_url;
      }
    }

    if (remoteNum > localNum && downloadUrl) {
      await setState({
        updateAvailable: remoteTag,
        updateUrl: downloadUrl,
        lastUpdateCheck: now,
      });
    } else {
      await setState({
        updateAvailable: "",
        updateUrl: "",
        lastUpdateCheck: now,
      });
    }
  } catch {
    // Silent failure on offline update check
  }
}

async function runSlaveAutoSync() {
  const state = await getState();
  if (state.mode === "slave" && state.token) {
    await pullBookmarksFromServer(false);
  } else {
    await updateBadge();
  }
  await checkForUpdates(false);
}

chrome.runtime.onStartup.addListener(runSlaveAutoSync);
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 30 });
  await runSlaveAutoSync();
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    runSlaveAutoSync();
  }
});

// --- Background GitHub Device Flow OAuth ---
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function startAndPollDeviceFlow() {
  const resp = await fetch("https://github.com/login/device/code", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: DEFAULT_CLIENT_ID,
      scope: "repo",
    }),
  });
  if (!resp.ok) {
    throw new Error(`Device Flow start failed (${resp.status})`);
  }
  const data = await resp.json();
  if (data.error) {
    throw new Error(data.error_description || data.error);
  }

  await setState({ pendingUserCode: data.user_code, lastError: "" });
  try {
    await chrome.notifications.create("gin_device_code", {
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "GIN-BookmarkSync — Код для GitHub",
      message: `Введите этот код на странице GitHub: ${data.user_code}`,
      requireInteraction: true,
    });
  } catch {
    // Notifications may be disabled by OS
  }
  // Run background polling loop so popup closing on tab focus doesn't interrupt auth
  pollInBackground(data.device_code, (data.interval || 5) * 1000, data.expires_in || 900);
  return data;
}

async function pollInBackground(deviceCode, intervalMs, expiresInSec) {
  devicePollActive = true;
  const deadline = Date.now() + expiresInSec * 1000;
  let waitMs = Math.max(intervalMs, 5000);

  try {
    while (devicePollActive && Date.now() < deadline) {
      await sleep(waitMs);
      if (!devicePollActive) break;

      const resp = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_id: DEFAULT_CLIENT_ID,
          device_code: deviceCode,
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        }),
      });
      if (!resp.ok) continue;

      const res = await resp.json();
      if (res.access_token) {
        const user = await fetchGitHubUser(res.access_token);
        await setState({
          token: res.access_token,
          username: user.login,
          pendingUserCode: "",
          lastError: "",
        });
        const st = await getState();
        if (st.mode === "slave") {
          await pullBookmarksFromServer(true);
        }
        break;
      } else if (res.error === "slow_down") {
        waitMs += 5000;
      } else if (res.error !== "authorization_pending") {
        await setState({ pendingUserCode: "", lastError: res.error_description || res.error });
        break;
      }
    }
  } catch (err) {
    await setState({ pendingUserCode: "", lastError: err.message });
  } finally {
    devicePollActive = false;
  }
}

// --- Message Bus for Popup ---
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    switch (msg.action) {
      case "getState":
        sendResponse({ ok: true, state: await getState() });
        break;
      case "push":
        sendResponse(await pushBookmarksToServer());
        break;
      case "pull":
        sendResponse(await pullBookmarksFromServer(Boolean(msg.force)));
        break;
      case "setMode":
        await setState({ mode: msg.mode });
        if (msg.mode === "slave") {
          const res = await pullBookmarksFromServer(false);
          sendResponse({ ok: true, syncResult: res, state: await getState() });
        } else {
          sendResponse({ ok: true, state: await getState() });
        }
        break;
      case "saveRepo":
        await setState({ repoName: (msg.repoName || DEFAULT_REPO).trim() || DEFAULT_REPO });
        sendResponse({ ok: true, state: await getState() });
        break;
      case "saveToken": {
        const token = (msg.token || "").trim();
        const user = await fetchGitHubUser(token);
        await setState({ token, username: user.login, pendingUserCode: "", lastError: "" });
        const st = await getState();
        if (st.mode === "slave") {
          await pullBookmarksFromServer(true);
        }
        sendResponse({ ok: true, state: await getState() });
        break;
      }
      case "startDeviceFlow": {
        const df = await startAndPollDeviceFlow();
        sendResponse({ ok: true, data: df });
        break;
      }
      case "logout":
        devicePollActive = false;
        await setState({
          token: "",
          username: "",
          dirty: false,
          lastSyncedSha: "",
          pendingUserCode: "",
          lastError: "",
        });
        sendResponse({ ok: true, state: await getState() });
        break;
      default:
        sendResponse({ ok: false, error: "Unknown action" });
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: err.message });
  });
  return true;
});
