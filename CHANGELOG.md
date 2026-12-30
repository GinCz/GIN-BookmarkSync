# Changelog

## v009 (2026-12-30)
- Removed `notifications` permission and all browser desktop toast notifications (`chrome.notifications`); status is indicated exclusively by the extension icon badge (`✓` / `!` / `?`).

## v008 (2026-12-30)
- Added automatic GitHub Releases update check (`checkForUpdates` in `background.js`) with in-popup download banner (`⬆️ Доступно обновление — Скачать`).
- Redesigned `GIN-BookmarkSync_Setup_v008.cmd` with colored Cyan/Yellow/Green console output, horizontal `=` dividers (zero vertical borders), and clear step-by-step instructions.
- Published public repository `GinCz/GIN-BookmarkSync` and GitHub Release `v008`.

## v007 (2026-12-30)
- Changed permanent installation folder from `C:\Windows\Temp\GIN-BookmarkSync` to `C:\Program Files\GIN-BookmarkSync` (`$env:ProgramFiles\GIN-BookmarkSync`) so Windows temp cleanup never deletes the extension.

## v006 (2026-12-30)
- **Slave Mode Badge Fix:** Slave browsers always display a green `✓` badge and never show the yellow `!` warning even if local bookmarks are touched.
- **In-Place Updates (Preserve Settings):** Changed installer target to fixed `C:\Windows\Temp\GIN-BookmarkSync` so future updates overwrite files in-place and preserve all extension settings/GitHub login (just click Reload `↻` in `chrome://extensions`).

## v005 (2026-12-30)
- **Safety Fix:** Changed default browser role from `"slave"` to `"unset"` (`? Не настроено`) so logging in on a primary browser never auto-overwrites local bookmarks before the user explicitly selects Master or Slave.
- **UX Fix:** Replaced static 8-character GitHub Device Flow code box with a clickable button (`📋 XXXX-XXXX`) that copies the code to clipboard on click.
- Built `GIN-BookmarkSync_Setup_v005.cmd` (28301 bytes, CRLF, elevated Admin PowerShell).

## v004 (2026-12-30)
- Built single-file self-elevating (Administrator) installer `GIN-BookmarkSync_Setup_v004.cmd` (CRLF, 27923 bytes).
- Extracts directly to `C:\Windows\Temp\GIN-BookmarkSync_YYYYMMDD_HHMMSS`, copies path to clipboard via both `Set-Clipboard` and `clip.exe`, prints the full path clearly in the CMD window, and keeps the window open until `exit` or `[X]`.

## v003 (2026-12-30)
- Added persistent Windows notification (`chrome.notifications`) showing the 8-character GitHub Device Flow code so it stays visible after the popup closes.
- Built standalone self-extracting `GIN-BookmarkSync_Setup_v003.cmd` (embedded Base64 ZIP, extracts to `C:\Windows\Temp\GIN-BookmarkSync_YYYYMMDD_HHMMSS`, copies path to clipboard, and opens browser extensions page).

## v002 (2026-12-30)
- Embedded public GitHub OAuth `Client ID` (`Ov23lilk6djhKA9mfAsK`) for 1-click "Sign in with GitHub" Device Flow.
- Moved Device Flow polling to `background.js` so closing the popup on tab switch does not cancel authentication.
- Auto-copies the 8-character Device Flow code to clipboard before opening `github.com/login/device`.
- Simplified login UI (single primary GitHub button + collapsible PAT fallback).
- Added 1-click Windows `.cmd` installer (`Install_GIN-BookmarkSync_v002.cmd`) that extracts to `%LOCALAPPDATA%\GIN-BookmarkSync`, copies path to clipboard, and opens extensions page.

## v001 (2026-12-30)
- Initial release of `GIN-BookmarkSync` Manifest V3 extension for Cent Browser, Brave, and Chrome.
- Added Master/Slave synchronization modes via private GitHub repository (`bookmarks.json`).
- Added dynamic badge indicators: yellow `!` for unsaved local changes, green `✓` when synced.
- Added GitHub Device Flow OAuth login and Personal Access Token fallback (no hardcoded secrets).
- Auto-creates private repository `GIN-Bookmarks` on first Master push if it does not exist.
