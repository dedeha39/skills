---
name: usage-report
description: Use when the user asks "how much did I use Claude Code", "what would this cost", "usage report", "token usage", "which project or day was heaviest", "main chat vs subagents", or wants the live usage dashboard or mini strip. Reads local Claude Code, Codex CLI, Antigravity, opencode and Ollama logs (token counts only, never prompt text) and shows usage per agent, day, project and model with an API-equivalent cost, as a static HTML report (plus CSV and summary JSON) or a live local server on http://127.0.0.1:3847 with a 1-line mini strip at /?mini=1. Models without a known price are flagged "unpriced", never counted as $0. Zero dependencies, Windows/macOS/Linux, Node 18+.
license: MIT
compatibility: Node.js 18 or newer. Reads ~/.claude/projects, ~/.codex/sessions and ~/.gemini/antigravity/brain; no network access needed (the optional subscription-limits panel, off by default, asks api.anthropic.com and chatgpt.com).
metadata:
  version: "0.3.0"
  author: dedeha39
---

# Usage report and live monitor

Scripts live in `${CLAUDE_SKILL_DIR}/scripts/` (if that variable is not substituted, use the `scripts/` folder next to this file). No usage data is uploaded; only token counts, model ids, timestamps and project folder names are read.

## One-shot report

```bash
node "${CLAUDE_SKILL_DIR}/scripts/usage-report.mjs" --open
```

Writes `usage-report.html`, `usage-report.csv` and `usage-summary.json` to the user data folder (printed on exit; `--out-dir DIR` to change) and opens the HTML.

## Live dashboard

1. Check first: `curl -fsS -m 1 http://127.0.0.1:3847/api/health`. If it answers, just give the user the URL.
2. Otherwise start it in the background (Bash tool background option, not `&` in a foreground command):
   `node "${CLAUDE_SKILL_DIR}/scripts/usage-live.mjs" --open`
   Launchers: `scripts/usage-live.cmd` / `usage-live.ps1` (Windows), `scripts/usage-live.sh` (macOS/Linux).
3. Views: `/` 3D towers (one per day, each cube a fixed amount of money, colour = model; below it totals, projects, models with the dates they were used, and local Ollama models), `/detail` the full dashboard on one screen (cost, tokens and calls are the tabs of the chart; chart by project/model/agent or as a 3D comb; project list with a link to each project's notes, comparison with the previous period, top models, 12 weeks, hours, tables with CSV, project notes at `/detail?view=notes`, Ctrl+K search, picture to share, light/dark), `/classic` the older overview, `/usage` its telemetry, `/brain` its Project Brain docs, `/?mini=1` 1-line strip. JSON: `/api/data`, `/api/mini`, `/api/grid` (day x hour), `/api/local` (Ollama), `/api/limits`.
4. Local models: read from Ollama's `server*.log`; parsed calls are kept in `ollama-history.jsonl` because Ollama rotates its logs. The output of an `ollama serve` started by a Claude session is read from that session's task files; one typed in a plain terminal keeps no record.
5. Subscription limits are off until the user clicks "Show remaining limits". Only then are the local Claude Code / Codex logins sent, and only to api.anthropic.com / chatgpt.com. Never turn this on for the user.

Flags: `--port`, `--host` (default `127.0.0.1`; never expose it unless the user asks), `--open`, `--projects-dir`, `--codex-dir`, `--antigravity-dir`, `--repos a,b`, `--demo` (synthetic data, for screenshots). Run `--help` for all. Autostart (Task Scheduler, launchd, systemd): [references/autostart.md](references/autostart.md).

## Answering the user

1. Use `/api/data` if the server runs, otherwise the report's `usage-summary.json` / console line.
2. Summarise in the user's language: total, split by agent, last 7 days, today; heaviest day, project and model; main chat vs subagents; the main cost driver (usually cache reads in long sessions: suggest a fresh chat after a big task).
3. If models are listed as unpriced, say so: their calls are counted but not in the dollar total. Prices come from `scripts/prices.json` (`lastVerified` date and a source URL per model); local overrides go in `prices.local.json` in the config folder ([references/pricing.md](references/pricing.md)).
4. Always add: dollar figures are API list-price equivalents; on a subscription the user pays the plan.

Never screenshot or share the real dashboard without the user's consent; use `--demo` for anything public.
