@echo off
chcp 65001 >nul
setlocal
title Phone OBS
cd /d "%~dp0"
node server.mjs --open
if errorlevel 1 pause
endlocal
