@echo off
setlocal EnableDelayedExpansion
title GIN-BookmarkSync v002 Installer
set "ZIP_FILE=%~dp0GIN-BookmarkSync_v002.zip"
set "TARGET_DIR=%LOCALAPPDATA%\GIN-BookmarkSync"
if not exist "%ZIP_FILE%" (
    echo [ERROR] GIN-BookmarkSync_v002.zip not found next to this script!
    pause
    exit /b 1
)
echo Extracting GIN-BookmarkSync v002 to %TARGET_DIR% ...
powershell -NoProfile -Command "Expand-Archive -Path '%ZIP_FILE%' -DestinationPath '%TARGET_DIR%' -Force"
if errorlevel 1 (
    echo [ERROR] Extraction failed.
    pause
    exit /b 1
)
echo | set /p="%TARGET_DIR%" | clip
echo.
echo [OK] Extracted to: %TARGET_DIR%
echo [OK] Path copied to clipboard! Press Ctrl+V in the browser folder dialog.
echo.
set "CENT_EXE=%LOCALAPPDATA%\CentBrowser\Application\chrome.exe"
set "BRAVE_EXE=%ProgramFiles%\BraveSoftware\Brave-Browser\Applicationrave.exe"
set "CHROME_EXE=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if exist "%CENT_EXE%" start "" "%CENT_EXE%" "chrome://extensions"
if exist "%BRAVE_EXE%" start "" "%BRAVE_EXE%" "brave://extensions"
if not exist "%CENT_EXE%" if not exist "%BRAVE_EXE%" if exist "%CHROME_EXE%" start "" "%CHROME_EXE%" "chrome://extensions"
pause
