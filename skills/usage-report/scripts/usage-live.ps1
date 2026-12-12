# Starts the live usage dashboard in the background (if it is not already running) and opens it.
#   powershell -ExecutionPolicy Bypass -File usage-live.ps1 [-Port 3847] [-NoOpen] [-- extra usage-live.mjs flags]
param(
  [int]$Port = 3847,
  [switch]$NoOpen,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest
)
$ErrorActionPreference = 'Stop'
$url = "http://127.0.0.1:$Port/"
function Test-Up { try { (Invoke-WebRequest -Uri "${url}api/health" -UseBasicParsing -TimeoutSec 1).StatusCode -eq 200 } catch { $false } }
if (-not (Test-Up)) {
  $node = (Get-Command node -ErrorAction Stop).Source
  $logDir = Join-Path $env:LOCALAPPDATA 'usage-report'
  New-Item -ItemType Directory -Force $logDir | Out-Null
  $script = Join-Path $PSScriptRoot 'usage-live.mjs'
  $args2 = @("`"$script`"", '--port', "$Port") + @($Rest | Where-Object { $_ })
  Start-Process -FilePath $node -ArgumentList $args2 -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logDir 'usage-live.log') -RedirectStandardError (Join-Path $logDir 'usage-live.err.log')
  for ($i = 0; $i -lt 40 -and -not (Test-Up); $i++) { Start-Sleep -Milliseconds 250 }
}
if (-not $NoOpen) { Start-Process $url }
$url
