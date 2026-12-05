# dedeha39/skills

**Open-source, cross-agent engineering skills and zero-dependency local dashboards for Google Antigravity, Claude Code, Codex, and Cursor.** Includes persistent repository memory (`project-brain`), mandatory end-of-session hygiene (`session-close`), and a real-time token & cost monitor (`usage-report` + `usage-live.mjs`) supporting **both Claude Code and Google Antigravity**.

[![License: MIT](https://img.shields.io/badge/License-MIT-111111?style=flat-square)](LICENSE)
[![Skills: 3](https://img.shields.io/badge/Skills-3-111111?style=flat-square)](skills/)
[![Dependencies: 0](https://img.shields.io/badge/Dependencies-0-111111?style=flat-square)](scripts/usage-report.mjs)
[![Works with](https://img.shields.io/badge/Works%20with-Antigravity%20%7C%20Claude%20Code%20%7C%20Codex-111111?style=flat-square)](llms.txt)

> Building a full mobile or web product from scratch? See the 19-skill companion pipeline: **[dedeha39/app-factory](https://github.com/dedeha39/app-factory)**.

---

## Included Skills

| Skill | What it does | Best for |
|---|---|---|
| **[`project-brain`](skills/project-brain/SKILL.md)** | Persistent repo memory (`AGENTS.md`, `GLOSSARY.md`, append-only `journal/`, numbered `decisions/`, `bugs/`, `research/`, `STATUS.md` assumptions, `owner-preferences.md`, privacy pre-commit hook) + local HTML board | Any software, API, data, or research repo that must survive lost chats and model switches |
| **[`session-close`](skills/session-close/SKILL.md)** | End-of-day / end-of-session checklist: logs commands + outputs, writes ADRs/bug files, refreshes `STATUS.md` assumptions, runs `check-private.js`, updates HTML board | Wrapping up a work stretch cleanly before closing or switching models |
| **[`usage-report`](skills/usage-report/SKILL.md)** | Local **Claude Code + Antigravity** usage dashboard (dark/light theme, agent filter, KPI sparklines, streamgraph, 12-week honeycomb heatmap, CSV, `usage-summary.json`) + **Live SSE Mini Bar** (`http://localhost:3847/?mini=1`) | Tracking heavy projects, cache efficiency, main vs. sub-agent cost, and live session spend |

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

## Local Dashboards (Zero Dependencies, 100% Offline)

### 1. Live AI Usage Dashboard (`usage-live.mjs`) & Static Report (`usage-report.mjs`)
Reads token counts only (never prompt/response text) from `~/.claude/projects/**/*.jsonl` and `~/.gemini/antigravity/brain/*/.system_generated/logs/transcript.jsonl`:

- **Live Mode (auto-updates every 3s via SSE):**
  ```bash
  node scripts/usage-live.mjs
  ```
  - Full dashboard: `http://localhost:3847`
  - Compact 1-line floating strip: `http://localhost:3847/?mini=1` (or click **Mini**)
  - Windows double-click: `scripts/usage-live.cmd`
- **One-Shot Static Export (`usage-report.html`, `usage-report.csv`, `usage-summary.json`):**
  ```bash
  node scripts/usage-report.mjs
  ```

### 2. Project Brain Board (`tools/project-brain-board.js`)
Generates an offline HTML viewer across one or multiple repositories (`journals`, `ADRs`, `bugs`, `STATUS.md` assumptions, `BACKLOG.md`, `GLOSSARY.md`):

```bash
node tools/project-brain-board.js /path/to/repo --out .local/project-brain-board.html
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
