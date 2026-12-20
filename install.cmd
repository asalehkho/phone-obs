@echo off
setlocal
cd /d "%~dp0"
where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 LTS from https://nodejs.org/en/download and try again.
  pause
  exit /b 1
)
call npm.cmd ci --ignore-scripts --no-audit --no-fund
if errorlevel 1 (
  echo Installation failed. Check the message above and your internet connection.
  pause
  exit /b 1
)
echo Installation complete. Double-click start.cmd to open the desktop panel.
pause
