# Removes Windows logon auto-start entries and stops the running AI Usage watchdog + live server.
$ErrorActionPreference = 'SilentlyContinue'

$startupVbs = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\AI-Usage-Live.vbs'
if (Test-Path $startupVbs) {
  Remove-Item $startupVbs -Force
  "Removed Startup launcher: $startupVbs"
}

$null = & schtasks.exe /Delete /TN 'AI-Usage-Live-Dashboard' /F 2>&1
if ($LASTEXITCODE -eq 0) {
  "Removed Scheduled Task: AI-Usage-Live-Dashboard"
}

$procs = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -match 'usage-watchdog\.ps1' }
foreach ($p in $procs) {
  Stop-Process -Id $p.ProcessId -Force
  "Stopped watchdog PID $($p.ProcessId)"
}

$nodeProcs = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -match 'usage-live\.mjs' }
foreach ($p in $nodeProcs) {
  Stop-Process -Id $p.ProcessId -Force
  "Stopped usage-live server PID $($p.ProcessId)"
}

"Auto-start uninstalled."
