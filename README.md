# dedeha39/skills

**Open-source, cross-agent engineering skills and zero-dependency local dashboards for Google Antigravity, Claude Code, Codex, and Cursor.** Includes persistent repository memory (`project-brain`), mandatory end-of-session hygiene (`session-close`), and the **Workspace Brain + AI Usage** monitor (`usage-report` + `usage-live.mjs`) supporting **Claude Code, Google Antigravity, and OpenAI Codex CLI**.

[![License: MIT](https://img.shields.io/badge/License-MIT-111111?style=flat-square)](LICENSE)
[![Skills: 3](https://img.shields.io/badge/Skills-3-111111?style=flat-square)](skills/)
[![Dependencies: 0](https://img.shields.io/badge/Dependencies-0-111111?style=flat-square)](scripts/usage-report.mjs)
[![Works with](https://img.shields.io/badge/Works%20with-Antigravity%20%7C%20Claude%20Code%20%7C%20Codex-111111?style=flat-square)](llms.txt)

> Building a full mobile or web product from scratch? See the 19-skill companion pipeline: **[dedeha39/app-factory](https://github.com/dedeha39/app-factory)**.

---

## Included Skills (Distinct Roles, Unified Dashboard)

Each skill has one focused job so contexts stay small and clean, and all three converge in the **Unified Command Center** (`http://localhost:3847`):

| Skill | Role | What it owns |
|---|---|---|
| **[`project-brain`](skills/project-brain/SKILL.md)** | **Memory Schema** | `AGENTS.md`, `GLOSSARY.md`, append-only `journal/`, numbered `decisions/`, `bugs/`, `research/`, `STATUS.md` assumptions, `owner-preferences.md`, privacy pre-commit hook |
| **[`session-close`](skills/session-close/SKILL.md)** | **Closure Ritual** | End-of-session checklist: appends today's verified outputs, writes ADRs/bugs, updates `STATUS.md` assumptions, runs `check-private.js`, refreshes board + handoff |
| **[`usage-report`](skills/usage-report/SKILL.md)** | **Usage + Brain** | Local **Claude Code + Antigravity + Codex CLI** cost/token collector, Obsidian dark/light sparklines + streamgraph + 24h `1d` hourly pulse + `12-week` honeycomb heatmap + `Ctrl+K` palette, CSV/`usage-summary.json`, + live SSE Mini Bar (`/?mini=1`) |

---

## Installation

### Option A: `skills` CLI (Install All or Pick Individual Skills)

```bash
# Install all skills
npx skills@latest add dedeha39/skills

# Or install a single skill
npx skills@latest add dedeha39/skills --skill project-brain
npx skills@latest add dedeha39/skills --skill session-close
npx skills@latest add dedeha39/skills --skill usage-report
```

### Option B: PowerShell Installer (Skills + Templates + Local Live Dashboards)

```powershell
# 1. Install all skills into an Antigravity project (.agents\skills)
.\install.ps1 -Project C:\path\to\project

# 2. Install only specific skills
.\install.ps1 -Project C:\path\to\project -Skills project-brain,session-close

# 3. Scaffold Project Brain templates, hooks, and board tool into any repo
.\install.ps1 -Project C:\path\to\project -Templates C:\path\to\project

# 4. Install skill + local static & LIVE usage dashboard scripts into %USERPROFILE%\claude-usage\
.\install.ps1 -Target All -InstallScripts
```

---

## Local Dashboards & Auto-Start (Zero Dependencies, 100% Offline)

### 1. Workspace Brain + AI Usage LIVE (`usage-live.mjs`) + Self-Healing Watchdog
Streams token counts (never prompt/response text) from `~/.claude/projects/**/*.jsonl`, `~/.gemini/antigravity/brain/*/.system_generated/logs/transcript.jsonl`, and `~/.codex/sessions/**/*.jsonl`, combined with watched & auto-discovered repos' memory docs (fast `<50ms` `event: brain` SSE push on Markdown edits without re-parsing logs). Chats opened at a parent workspace that work predominantly inside a single nested child repo or sub-project Brain are automatically attributed to that child project across all three agents:

- **Live Endpoints (one unified SPA, auto-updating every 3s via SSE):**
  - Unified Overview (Telemetry + Project Brain memory): `http://localhost:3847`
  - Focused Telemetry view (full sidebar & view switcher intact): `http://localhost:3847/usage`
  - Focused Project Brain explorer (automatically discovers local Claude Code + Antigravity repos with `docs/`): `http://localhost:3847/brain`
  - Compact 1-line floating strip (`Expand` returns cleanly to `/`): `http://localhost:3847/?mini=1`
  - Health / JSON APIs: `/api/health`, `/api/data`, `/api/brain`
- **Windows Zero-Admin Logon Auto-Start & Self-Healing Watchdog:**
  ```powershell
  # Install skills, local scripts, logon auto-start, and self-healing watchdog:
  .\install.ps1 -Target All -InstallScripts -AutoStart -Repos @("C:\path\to\repo")

  # Or install / uninstall auto-start directly from %USERPROFILE%\claude-usage\:
  powershell -File "$env:USERPROFILE\claude-usage\install-autostart.ps1" -Repos @("C:\path\to\repo")
  powershell -File "$env:USERPROFILE\claude-usage\uninstall-autostart.ps1"
  ```
  - Double-click `scripts/usage-live.cmd` anytime to bring the server up silently and open `http://localhost:3847`.
- **One-Shot Static Export (`usage-report.html`, `usage-report.csv`, `usage-summary.json`):**
  ```bash
  node scripts/usage-report.mjs
  ```

### 2. Static Workspace Brain + AI Usage Board (`tools/project-brain-board.js`)
Generates an offline self-contained **Workspace Brain + AI Usage** HTML dashboard across one or multiple repositories using a **3-tier universal memory discovery engine** (stopping cleanly at nested `.git` / Brain child boundaries while auto-discovering direct depth-1 child repositories and sub-project brains independently without manual `repos.json` edits):
1. **Tier 1 (`BRAIN`):** Structured Project Brain (`docs/journal/`, `docs/decisions/`, `docs/bugs/`, `docs/plan/STATUS.md`).
2. **Tier 1.5 (`SUPER`, built-in `obra/superpowers` support):** Automatically discovers `docs/superpowers/specs/`, `docs/superpowers/plans/`, and `docs/plans/` with checklist completion counts (`- [x]` / `- [ ]`).
3. **Tier 2 (`DOCS`, zero-config):** Automatically discovers `AGENTS.md`, `CLAUDE.md`, `*STATUS*`, `*PLAN*`, `*HANDOFF*`, `CHANGELOG.md`, `adr/`, `notes/`, `memory/`, `docs/` in any repo.
4. **Tier 3 (`.brain.json`):** Optional custom per-repo folder map.

Features `Neural Prism` SVG branding & live favicon, sidebar project filter, and **`Ctrl+K` quick jump palette**. Pass `--no-usage` for a shareable memory-only snapshot:

```bash
node tools/project-brain-board.js /path/to/repo --out .local/project-brain-board.html
node tools/project-brain-board.js /path/to/repo --no-usage --out board-public.html
```

---

## FAQ

**Why one `dedeha39/skills` repo instead of separate repos per skill?**
A single skills monorepo keeps stars, SEO/GEO authority, and `skills.sh` installs consolidated while still letting anyone install individual skills via `npx skills add dedeha39/skills --skill <name>`.

**Does `usage-report` / `usage-live` upload any logs or prompt text?**
No. Everything runs locally on `127.0.0.1` with zero external requests or CDNs, and OS user paths are stripped from project labels.

**Are dollar figures actual invoices?**
Dollar figures reflect public API list prices (Anthropic + Gemini). On flat subscription plans you pay your plan—use the numbers to spot heavy projects, sub-agent spikes, and cache misses.

## License

[MIT](LICENSE)
