@echo off
rem Builds the static Claude Code + Antigravity usage dashboard and opens it (double-click this file).
node "%~dp0usage-report.mjs" && start "" "%~dp0usage-report.html"
