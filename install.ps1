# Installs dedeha39/skills, Project Brain templates, privacy hooks, and live usage dashboard scripts.
#
#   .\install.ps1 -Project <dir>                           install skills into <dir>\.agents\skills
#   .\install.ps1 -Project <dir> -Skills project-brain     install only named skill(s)
#   .\install.ps1 -Project <dir> -Templates <dir>          scaffold AGENTS.md, CLAUDE.md, docs/, scripts/, .githooks/
#   .\install.ps1 -Target All -InstallScripts              also install usage-report/usage-live scripts into %USERPROFILE%\claude-usage\
param(
  [string]$Project,
  [string]$Templates,
  [string[]]$Skills,
  [ValidateSet('Antigravity', 'Claude', 'All')]
  [string]$Target = 'Antigravity',
  [switch]$InstallScripts
)
$ErrorActionPreference = 'Stop'
$kit = $PSScriptRoot
$projectRoot = if ($Project) {
  if (-not (Test-Path $Project)) { New-Item -ItemType Directory -Force $Project | Out-Null }
  (Resolve-Path $Project).Path
} else {
  $null
}

function Copy-SelectedSkills([string]$SkillsDest) {
  New-Item -ItemType Directory -Force $SkillsDest | Out-Null
  $dirs = Get-ChildItem (Join-Path $kit 'skills') -Directory
  if ($Skills -and $Skills.Count -gt 0) {
    $dirs = $dirs | Where-Object { $Skills -contains $_.Name }
  }
  foreach ($d in $dirs) {
    $targetDir = Join-Path $SkillsDest $d.Name
    if (Test-Path $targetDir) { Remove-Item $targetDir -Recurse -Force }
    Copy-Item $d.FullName $targetDir -Recurse
    "skill  [$SkillsDest] $($d.Name)"
  }
}

if ($Target -eq 'Antigravity' -or $Target -eq 'All') {
  $agySkills = if ($projectRoot) { Join-Path $projectRoot '.agents\skills' } else { Join-Path $env:USERPROFILE '.gemini\config\skills' }
  Copy-SelectedSkills $agySkills
}

if ($Target -eq 'Claude' -or $Target -eq 'All') {
  $claudeBase = if ($projectRoot) { Join-Path $projectRoot '.claude' } else { Join-Path $env:USERPROFILE '.claude' }
  Copy-SelectedSkills (Join-Path $claudeBase 'skills')
}

if ($Templates) {
  if (-not (Test-Path $Templates)) { New-Item -ItemType Directory -Force $Templates | Out-Null }
  $dest = (Resolve-Path $Templates).Path
  $src = Join-Path $kit 'skills\project-brain\assets\templates'
  Get-ChildItem $src -Recurse -File -Force | ForEach-Object {
    $rel = $_.FullName.Substring($src.Length + 1)
    $rel = $rel -replace '^CLAUDE\.template\.md$', 'CLAUDE.md'
    $rel = $rel -replace '^AGENTS\.template\.md$', 'AGENTS.md'
    $to = Join-Path $dest $rel
    if (Test-Path $to) {
      "kept   $rel (already there)"
    } else {
      New-Item -ItemType Directory -Force (Split-Path $to -Parent) | Out-Null
      Copy-Item $_.FullName $to
      "new    $rel"
    }
  }

  $boardSrc = Join-Path $kit 'tools\project-brain-board.js'
  $boardDest = Join-Path $dest 'scripts\project-brain-board.js'
  if (Test-Path $boardSrc) {
    if (Test-Path $boardDest) {
      "kept   scripts\project-brain-board.js (already there)"
    } else {
      New-Item -ItemType Directory -Force (Split-Path $boardDest -Parent) | Out-Null
      Copy-Item $boardSrc $boardDest
      "new    scripts\project-brain-board.js"
    }
  }
}

if ($InstallScripts) {
  $dest = Join-Path $env:USERPROFILE 'claude-usage'
  New-Item -ItemType Directory -Force $dest | Out-Null
  @('usage-report.mjs', 'usage-report.cmd', 'usage-live.mjs', 'usage-live.cmd') | ForEach-Object {
    Copy-Item (Join-Path $kit "scripts\$_") (Join-Path $dest $_) -Force
  }
  "scripts [$dest] usage-report.mjs, usage-report.cmd, usage-live.mjs, usage-live.cmd"
}

"installed target=$Target"
