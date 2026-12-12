@echo off
rem Starts the live usage dashboard hidden in the background (if needed) and opens it. Double-click or run: usage-live.cmd [port]
setlocal
set "PORT=%~1"
if "%PORT%"=="" set "PORT=3847"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0usage-live.ps1" -Port %PORT%
