@echo off
setlocal
cd /d "%~dp0"

where node.exe >nul 2>nul
if errorlevel 1 goto :missing_node

where npm.cmd >nul 2>nul
if errorlevel 1 goto :missing_npm

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-preview.ps1"
if errorlevel 1 goto :startup_failed
echo.
echo Rafiq Al-Quran is running at http://127.0.0.1:4173
exit /b 0

:missing_node
echo ERROR: Node.js was not found on PATH. Install Node.js LTS, then try again.
goto :failed

:missing_npm
echo ERROR: npm.cmd was not found. Repair the Node.js installation, then try again.
goto :failed

:startup_failed
echo ERROR: Startup failed. Read the message above and the preview log in %%TEMP%%.
goto :failed

:failed
echo.
pause
exit /b 1
