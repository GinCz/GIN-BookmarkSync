# GIN-BookmarkSync (v001)

Master/Slave Chromium browser extension for synchronizing bookmarks between **Cent Browser**, **Brave**, and **Chrome** via a private **GitHub** repository.

## Architecture
- **Manifest V3** Chromium extension (`src/`).
- **Master Mode (Primary Browser):**
  - Monitors `chrome.bookmarks` events (`onCreated`, `onRemoved`, `onChanged`, `onMoved`, `onImportEnded`).
  - Displays a **yellow `!` badge** whenever local bookmarks differ from the last synced state.
  - Clicking **"Save to Server"** pushes the full bookmark tree (`bookmarks.json`) to your private GitHub repository and switches the badge to a **green `✓`**.
- **Slave Mode (Secondary Browsers):**
  - Checks the remote `bookmarks.json` SHA on browser startup (`chrome.runtime.onStartup`), installation, and periodic alarm (every 30 minutes) or manual click.
  - If the server version differs from local state (or if local bookmarks were modified), discards local changes and mirrors the exact server bookmark tree.
- **Authentication:**
  - Supports **GitHub Device Flow OAuth** (sign in via browser on `github.com/login/device` with your GitHub login/password, no token hardcoded in the extension).
  - Also supports **Personal Access Token** (`repo` scope) entered directly in the extension popup.

## Installation (Cent Browser / Brave / Chrome)
1. Download and extract `GIN-BookmarkSync_v001.zip` (or load `src/` directly).
2. Open `chrome://extensions` (or `brave://extensions`).
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the extracted folder containing `manifest.json`.
5. Click the extension icon, sign in to GitHub, choose **Master** (main browser) or **Slave** (other browsers), and sync.

## Delivery
- Packaged installer: `versions/GIN-BookmarkSync_Setup_v007.cmd` (self-extracting Admin CMD, installs to `C:\Program Files\GIN-BookmarkSync`).
- MEGA Cloud (retain strictly 2 latest versions):
  - `/MEGA/DOCS/desktop/`
  - `/MEGA/WIN-FLASH/Util-WINDOWS/N E T/`
  - `/MEGA/WIN-FLASH/Util-WINDOWS/N E T/Browser/Cent_Browser/`
