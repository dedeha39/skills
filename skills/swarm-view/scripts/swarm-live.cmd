@echo off
setlocal
rem Swarm view launcher (Windows). Starts the server hidden in the background if it is not running yet, then opens the browser.
rem Extra arguments are passed to swarm-live.mjs (e.g. --demo, --projects-dir DIR). Port: set SWARM_PORT (default 3848).
if "%SWARM_PORT%"=="" set SWARM_PORT=3848
where node >nul 2>nul || (echo Node.js 18+ is required: https://nodejs.org & exit /b 1)
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:%SWARM_PORT%/api/health' -UseBasicParsing -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1"
if errorlevel 1 (
  powershell -NoProfile -Command "$a = @('\"%~dp0swarm-live.mjs\"','--port','%SWARM_PORT%') + ('%*'.Trim() -split '\s+' | Where-Object { $_ }); Start-Process -WindowStyle Hidden -FilePath 'node' -ArgumentList $a -RedirectStandardOutput (Join-Path $env:TEMP 'swarm-live.log') -RedirectStandardError (Join-Path $env:TEMP 'swarm-live.err.log')"
  powershell -NoProfile -Command "for($i=0;$i -lt 20;$i++){ Start-Sleep -Milliseconds 500; try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:%SWARM_PORT%/api/health' -UseBasicParsing -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } } catch {} }; exit 1"
  if errorlevel 1 (echo Swarm view did not start. See %TEMP%\swarm-live.err.log & exit /b 1)
)
start "" "http://127.0.0.1:%SWARM_PORT%/"
