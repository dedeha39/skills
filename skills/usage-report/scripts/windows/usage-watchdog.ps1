# Self-healing background watchdog for AI Usage + Command Center LIVE server.
# Keeps node usage-live.mjs running and automatically restarts it if it exits or crashes.
param(
  [int]$Port = 3847
)

$ErrorActionPreference = 'SilentlyContinue'
$mutexName = "Local\AIUsageLiveWatchdog_$Port"
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($false, $mutexName, [ref]$createdNew)

$acquired = $false
try {
  $acquired = $mutex.WaitOne(0, $false)
} catch [System.Threading.AbandonedMutexException] {
  $acquired = $true
}

if (-not $acquired) {
  exit 0
}

function Test-ServerHealth([int]$TargetPort) {
  try {
    $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$TargetPort/api/health" -UseBasicParsing -TimeoutSec 2
    return ($resp.StatusCode -eq 200)
  } catch {
    return $false
  }
}

function Rotate-Log([string]$LogPath) {
  if (Test-Path $LogPath) {
    $len = (Get-Item $LogPath).Length
    if ($len -gt 1048576) {
      $old = "$LogPath.old"
      if (Test-Path $old) { Remove-Item $old -Force }
      Move-Item $LogPath $old -Force
    }
  }
}

try {
  if (Test-ServerHealth -TargetPort $Port) {
    exit 0
  }

  $nodeCmd = Get-Command node -ErrorAction Stop
  $nodeExe = $nodeCmd.Source
  # v0.2 layout: scripts\windows\usage-watchdog.ps1 -> scripts\usage-live.mjs; v0.1 flat installs keep both side by side.
  $scriptPath = Join-Path (Split-Path $PSScriptRoot -Parent) 'usage-live.mjs'
  if (-not (Test-Path $scriptPath)) { $scriptPath = Join-Path $PSScriptRoot 'usage-live.mjs' }
  $logDir = Join-Path $env:LOCALAPPDATA 'usage-report'
  New-Item -ItemType Directory -Force $logDir | Out-Null
  $outLog = Join-Path $logDir 'usage-live.log'
  $errLog = Join-Path $logDir 'usage-live.err.log'
  $backoff = 3

  while ($true) {
    if (Test-ServerHealth -TargetPort $Port) {
      Start-Sleep -Seconds 5
      continue
    }

    Rotate-Log $outLog
    Rotate-Log $errLog

    $stamp = (Get-Date).ToString('s')
    Add-Content -Path $outLog -Value "[$stamp] watchdog starting usage-live.mjs on port $Port"

    $started = Get-Date
    $proc = Start-Process -FilePath $nodeExe -ArgumentList @("`"$scriptPath`"", '--port', "$Port") -NoNewWindow -PassThru -RedirectStandardOutput $outLog -RedirectStandardError $errLog
    if ($proc) {
      $proc.WaitForExit()
      $elapsed = ((Get-Date) - $started).TotalSeconds
      $endStamp = (Get-Date).ToString('s')
      Add-Content -Path $outLog -Value "[$endStamp] usage-live.mjs exited (code=$($proc.ExitCode), uptime=${elapsed}s)"
      if ($elapsed -ge 30) {
        $backoff = 3
      } else {
        $backoff = [Math]::Min(30, $backoff * 2)
      }
    } else {
      $backoff = 10
    }

    Start-Sleep -Seconds $backoff
  }
} finally {
  if ($acquired) {
    $mutex.ReleaseMutex()
  }
  $mutex.Dispose()
}
