@echo off
rem Launches the real-time Claude Code + Antigravity live usage server and opens it in your browser.
start "" "http://localhost:3847"
node "%~dp0usage-live.mjs"
