---
name: usage-report
description: Use when the user asks "how much did I use Claude Code", "what would this cost", "usage report", "token usage", "which project or day was heaviest", "main chat vs subagents", or wants the live usage dashboard or mini strip. Reads local Claude Code, Codex CLI and Antigravity logs (token counts only, never prompt text) and shows usage per agent, day, project and model with an API-equivalent cost, as a static HTML report (plus CSV and summary JSON) or a live local server on http://127.0.0.1:3847 with a 1-line mini strip at /?mini=1. Models without a known price are flagged "unpriced", never counted as $0. Zero dependencies, Windows/macOS/Linux, Node 18+.
license: MIT
compatibility: Node.js 18 or newer. Reads ~/.claude/projects, ~/.codex/sessions and ~/.gemini/antigravity/brain; no network access needed.
metadata:
  version: "0.2.0"
  author: dedeha39
---

# Usage report and live monitor

Scripts live in `${CLAUDE_SKILL_DIR}/scripts/` (if that variable is not substituted, use the `scripts/` folder next to this file). Nothing is uploaded; only token counts, model ids, timestamps and project folder names are read.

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
3. Views: `/` overview, `/usage` telemetry, `/brain` Project Brain docs, `/?mini=1` 1-line strip. JSON: `/api/data`, `/api/mini`.

Flags: `--port`, `--host` (default `127.0.0.1`; never expose it unless the user asks), `--open`, `--projects-dir`, `--codex-dir`, `--antigravity-dir`, `--repos a,b`, `--demo` (synthetic data, for screenshots). Run `--help` for all. Autostart (Task Scheduler, launchd, systemd): [references/autostart.md](references/autostart.md).

## Answering the user

1. Use `/api/data` if the server runs, otherwise the report's `usage-summary.json` / console line.
2. Summarise in the user's language: total, split by agent, last 7 days, today; heaviest day, project and model; main chat vs subagents; the main cost driver (usually cache reads in long sessions: suggest a fresh chat after a big task).
3. If models are listed as unpriced, say so: their calls are counted but not in the dollar total. Prices come from `scripts/prices.json` (`lastVerified` date and a source URL per model); local overrides go in `prices.local.json` in the config folder ([references/pricing.md](references/pricing.md)).
4. Always add: dollar figures are API list-price equivalents; on a subscription the user pays the plan.

Never screenshot or share the real dashboard without the user's consent; use `--demo` for anything public.
