---
name: usage-report
description: Show Claude Code and Antigravity usage per agent, day, project, model, and main-vs-subagent split with an API-equivalent cost using an interactive local HTML dashboard or real-time LIVE server (http://localhost:3847 and ?mini=1 compact strip, dark/light theme, streamgraph, 12-week honeycomb heatmap, CSV export, and summary JSON). Use when the user asks how much Claude Code or Antigravity was used, which day or project was heavy, what it would cost, or for the live/static usage dashboard.
---

# Usage Report & Live Monitor (Claude Code + Antigravity + Codex)

A zero-dependency local tool (nothing uploaded, no prompt/response text read into the report). It streams token usage from:
- **Claude Code:** `%USERPROFILE%\.claude\projects\**\*.jsonl` (`~/.claude/projects`)
- **Antigravity:** `%USERPROFILE%\.gemini\antigravity\brain\*\.system_generated\logs\transcript.jsonl` (`~/.gemini/antigravity/brain`)
- **OpenAI Codex CLI:** `%USERPROFILE%\.codex\sessions\**\*.jsonl` (`~/.codex/sessions`)

## Modes

1. **One-shot static dashboard (`usage-report.html`, `usage-report.csv`, `usage-summary.json`):**
   - `node "$env:USERPROFILE\claude-usage\usage-report.mjs"` (or `node scripts/usage-report.mjs`, or double-click `usage-report.cmd`).
2. **Unified Command Center LIVE server & Mini Bar (`http://localhost:3847`, `/usage`, `/?mini=1`):**
   - `node "$env:USERPROFILE\claude-usage\usage-live.mjs"` (or double-click `usage-live.cmd`).
   - Serves the **Unified Command Center** (Project Brain memory + live AI Spend telemetry) on `/`, full interactive Streamgraph + Heatmap on `/usage`, and compact 1-line live strip on `/?mini=1`.
   - Polls `.jsonl` logs and watched repo `docs/` mtimes every 3s and pushes SSE updates (`/events`) with near-zero idle CPU.
   - **Windows zero-admin auto-start + self-healing watchdog:** Run `install-autostart.ps1 -Repos @("C:\path\to\repo")` (or `install.ps1 -Target All -InstallScripts -AutoStart`). Removes cleanly with `uninstall-autostart.ps1`.
   - Note for Antigravity sandbox: start `usage-live.mjs` or `install-autostart.ps1` with `BypassSandbox: true` so the user's browser can reach `http://localhost:3847` and survive sandbox exit.

## Reporting Steps

1. Run `usage-report.mjs` (or query `http://127.0.0.1:3847/api/data` if the live server is running).
2. Open/provide `usage-report.html` or `http://localhost:3847` (plus `?mini=1` for the floating 1-line strip).
3. Summarise cleanly in the **user's language**:
   - Combined total, Claude Code vs. Antigravity split, last 7 days, and today;
   - Heaviest day, heaviest project, and top model;
   - Main chat vs. sub-agents split;
   - Primary cost driver (usually cache reads in long sessions — cure: start a fresh chat after a big task).
4. Always state the caveat: dollar figures show public API list-price equivalents. On flat subscriptions the user pays their plan; the numbers show relative load.
