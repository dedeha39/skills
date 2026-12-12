@echo off
rem Builds the static usage report and opens it (double-click this file). Extra flags are passed through.
node "%~dp0usage-report.mjs" --open %*
