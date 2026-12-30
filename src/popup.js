let currentPendingCode = "";

const $ = (id) => document.getElementById(id);

function sendMsg(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (resp) => {
      resolve(resp || { ok: false, error: "No response from background" });
    });
  });
}

function showError(msg) {
  const box = $("errorBox");
  if (!msg) {
    box.classList.add("hidden");
    box.textContent = "";
  } else {
    box.classList.remove("hidden");
    box.textContent = msg;
  }
}

function formatDate(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("ru-RU");
  } catch {
    return iso;
  }
}

function render(state) {
  showError(state.lastError || "");
  const pill = $("statusPill");

  if (state.updateAvailable && state.updateUrl) {
    $("updateDownloadBtn").textContent = `⬆️ Доступно обновление ${state.updateAvailable} — Скачать`;
    $("updateBanner").classList.remove("hidden");
    $("updateDownloadBtn").onclick = () => {
      chrome.tabs.create({ url: state.updateUrl });
    };
  } else {
    $("updateBanner").classList.add("hidden");
  }

  if (!state.token) {
    $("loginView").classList.remove("hidden");
    $("mainView").classList.add("hidden");
    pill.textContent = "Вход";
    pill.className = "status-pill status-off";

    if (state.pendingUserCode) {
      currentPendingCode = state.pendingUserCode;
      $("deviceCodeBtn").textContent = `📋 ${state.pendingUserCode}`;
      $("deviceFlowBox").classList.remove("hidden");
    } else {
      currentPendingCode = "";
      $("deviceFlowBox").classList.add("hidden");
    }
    return;
  }

  $("loginView").classList.add("hidden");
  $("mainView").classList.remove("hidden");

  $("userLabel").textContent = `@${state.username || "github"}`;
  $("repoLabel").textContent = `Репозиторий: ${state.repoName || "GIN-Bookmarks"}`;
  $("repoInput").value = state.repoName || "GIN-Bookmarks";
  $("syncTimeLabel").textContent = `Синхронизация: ${formatDate(state.lastSyncTime)}`;

  const isMaster = state.mode === "master";
  const isSlave = state.mode === "slave";
  $("masterModeBtn").className = `mode-btn ${isMaster ? "active-master" : ""}`;
  $("slaveModeBtn").className = `mode-btn ${isSlave ? "active-slave" : ""}`;

  if (state.mode === "unset") {
    $("modeHint").textContent =
      "⚠️ Роль не выбрана! Выберите «Главный (Master)» на основном браузере или «Зависимый (Slave)» на остальных.";
    $("primaryActionBtn").classList.add("hidden");
    $("secondaryActionBtn").classList.add("hidden");
    pill.textContent = "? Не настроено";
    pill.className = "status-pill status-off";
  } else if (isMaster) {
    $("secondaryActionBtn").classList.remove("hidden");
    $("modeHint").textContent =
      "Главный браузер: изменения помечаются жёлтым (!). Нажмите кнопку ниже, чтобы сохранить на сервер.";
    $("primaryActionBtn").classList.remove("hidden");
    $("secondaryActionBtn").textContent = "Загрузить с сервера (перезаписать локальные)";
    if (state.dirty) {
      $("primaryActionBtn").textContent = "⚠️ Сохранить изменения на сервер";
      $("primaryActionBtn").className = "btn btn-amber";
      pill.textContent = "! Есть изменения";
      pill.className = "status-pill status-dirty";
    } else {
      $("primaryActionBtn").textContent = "✓ Сохранено на сервере (Отправить снова)";
      $("primaryActionBtn").className = "btn btn-green";
      pill.textContent = "✓ Сохранено";
      pill.className = "status-pill status-ok";
    }
  } else {
    $("secondaryActionBtn").classList.remove("hidden");
    $("modeHint").textContent =
      "Зависимый браузер: при запуске автоматически загружает закладки с сервера, отменяя локальные правки.";
    $("primaryActionBtn").classList.add("hidden");
    $("secondaryActionBtn").textContent = "🔄 Обновить с сервера сейчас";
    pill.textContent = "✓ Синхронизировано";
    pill.className = "status-pill status-ok";
  }
}

async function refresh() {
  const res = await sendMsg({ action: "getState" });
  if (res.ok) render(res.state);
}

$("tokenLoginBtn").addEventListener("click", async () => {
  const token = $("tokenInput").value.trim();
  if (!token) return showError("Введите GitHub Token");
  $("tokenLoginBtn").disabled = true;
  const res = await sendMsg({ action: "saveToken", token });
  $("tokenLoginBtn").disabled = false;
  if (!res.ok) return showError(res.error);
  render(res.state);
});

$("deviceLoginBtn").addEventListener("click", async () => {
  showError("");
  $("deviceLoginBtn").disabled = true;
  const startRes = await sendMsg({ action: "startDeviceFlow" });
  $("deviceLoginBtn").disabled = false;
  if (!startRes.ok) {
    return showError(startRes.error);
  }

  const { user_code, verification_uri } = startRes.data;
  currentPendingCode = user_code;
  $("deviceCodeBtn").textContent = `📋 ${user_code}`;
  $("deviceFlowBox").classList.remove("hidden");

  try {
    await navigator.clipboard.writeText(user_code);
  } catch {
    // Clipboard write may fail if not focused; user can click deviceCodeBtn
  }
  setTimeout(() => {
    chrome.tabs.create({ url: verification_uri });
  }, 500);
});

$("deviceCodeBtn").addEventListener("click", async () => {
  if (!currentPendingCode) return;
  try {
    await navigator.clipboard.writeText(currentPendingCode);
    $("deviceCodeBtn").textContent = `✓ Скопировано: ${currentPendingCode}`;
    setTimeout(() => {
      if (currentPendingCode) $("deviceCodeBtn").textContent = `📋 ${currentPendingCode}`;
    }, 1500);
  } catch {
    showError("Не удалось скопировать в буфер");
  }
});

$("masterModeBtn").addEventListener("click", async () => {
  const res = await sendMsg({ action: "setMode", mode: "master" });
  if (res.ok) render(res.state);
});

$("slaveModeBtn").addEventListener("click", async () => {
  const res = await sendMsg({ action: "setMode", mode: "slave" });
  if (res.ok) render(res.state);
});

$("primaryActionBtn").addEventListener("click", async () => {
  $("primaryActionBtn").disabled = true;
  $("primaryActionBtn").textContent = "Сохранение...";
  const res = await sendMsg({ action: "push" });
  $("primaryActionBtn").disabled = false;
  if (!res.ok) showError(res.error);
  await refresh();
});

$("secondaryActionBtn").addEventListener("click", async () => {
  $("secondaryActionBtn").disabled = true;
  const res = await sendMsg({ action: "pull", force: true });
  $("secondaryActionBtn").disabled = false;
  if (!res.ok) showError(res.error);
  await refresh();
});

$("saveRepoBtn").addEventListener("click", async () => {
  const repoName = $("repoInput").value.trim();
  const res = await sendMsg({ action: "saveRepo", repoName });
  if (res.ok) render(res.state);
});

$("logoutBtn").addEventListener("click", async () => {
  const res = await sendMsg({ action: "logout" });
  if (res.ok) render(res.state);
});

// Listen for background state updates (e.g. when Device Flow completes)
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === "local") {
    refresh();
  }
});

refresh();
