# Installs zero-admin Windows logon auto-start and starts the self-healing LIVE server watchdog.
param(
  [string[]]$Repos,
  [int]$Port = 3847,
  [switch]$NoLaunch
)

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$hiddenVbs = Join-Path $here 'usage-live-hidden.vbs'
if (-not (Test-Path $hiddenVbs)) {
  throw "Missing launcher: $hiddenVbs"
}

if ($Repos -and $Repos.Count -gt 0) {
  $resolved = @()
  foreach ($r in $Repos) {
    if ($r -and (Test-Path $r)) {
      $resolved += (Resolve-Path $r).Path
    }
  }
  # Repos go into the per-user config file read by usage-live.mjs (%APPDATA%\usage-report\config.json).
  $cfgDir = Join-Path $env:APPDATA 'usage-report'
  New-Item -ItemType Directory -Force $cfgDir | Out-Null
  $cfgFile = Join-Path $cfgDir 'config.json'
  $cfg = @{}
  if (Test-Path $cfgFile) {
    try { (Get-Content $cfgFile -Raw | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $cfg[$_.Name] = $_.Value } } catch {}
  }
  $cfg['repos'] = @($resolved)
  $json = ConvertTo-Json -InputObject $cfg -Depth 4
  [System.IO.File]::WriteAllText($cfgFile, $json, (New-Object System.Text.UTF8Encoding($false)))
  "config.json written with $($resolved.Count) repo(s): $cfgFile"
}

$startupDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
New-Item -ItemType Directory -Force $startupDir | Out-Null
$startupVbs = Join-Path $startupDir 'AI-Usage-Live.vbs'
$escapedTarget = $hiddenVbs.Replace('"', '""')
$startupContent = "CreateObject(""WScript.Shell"").Run ""wscript.exe """"$escapedTarget"""""", 0, False"
Set-Content -Path $startupVbs -Value $startupContent -Encoding ASCII
"Startup launcher installed: $startupVbs"

$taskName = 'AI-Usage-Live-Dashboard'
$taskStatus = 'startup-folder-only'
try {
  $null = & schtasks.exe /Create /TN $taskName /TR "wscript.exe `"$hiddenVbs`"" /SC ONLOGON /F 2>&1
  if ($LASTEXITCODE -eq 0) {
    $taskStatus = 'scheduled-task+startup-folder'
  }
} catch {
  $taskStatus = 'startup-folder-only'
}
"Auto-start mode: $taskStatus"

function Test-Health([int]$TargetPort) {
  try {
    $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$TargetPort/api/health" -UseBasicParsing -TimeoutSec 2
    return ($resp.StatusCode -eq 200)
  } catch {
    return $false
  }
}

if (-not $NoLaunch) {
  if (-not (Test-Health -TargetPort $Port)) {
    Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$hiddenVbs`""
    $deadline = (Get-Date).AddSeconds(25)
    $healthy = $false
    while ((Get-Date) -lt $deadline) {
      Start-Sleep -Milliseconds 500
      if (Test-Health -TargetPort $Port) {
        $healthy = $true
        break
      }
    }
    if (-not $healthy) {
      throw "Watchdog started, but http://127.0.0.1:$Port/api/health did not respond within 25s."
    }
  }
  $health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 3
  "LIVE server healthy on port $Port (pid=$($health.pid), repos=$($health.repos), ready=$($health.ready))"
}
