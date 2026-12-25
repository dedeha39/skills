# usage-report in depth

`skills/usage-report/scripts/` holds everything; nothing outside the folder is needed.

| File | Purpose |
|---|---|
| `usage-report.mjs` | One-shot report: `usage-report.html`, `usage-report.csv`, `usage-summary.json` |
| `usage-live.mjs` | Live server (default `http://127.0.0.1:3847`) |
| `prices.json` | Price table with `lastVerified` and a source URL per model |
| `lib/collector.mjs` | Incremental log reader and aggregation |
| `lib/pricing.mjs`, `lib/config.mjs`, `lib/delta.mjs`, `lib/demo.mjs` | Prices, flags/config/Host guard, SSE diffs, synthetic data |
| `lib/ollama.mjs`, `lib/agy-models.mjs`, `lib/limits.mjs` | Local Ollama logs, Antigravity model names, optional subscription limits |
| `ui/` | The summary and detail pages, with three.js r180 (MIT) and the Archivo font (OFL) in `ui/vendor/` |
| `usage-live.cmd` / `.ps1` / `.sh`, `usage-report.cmd` / `.sh` | Launchers |
| `windows/` | Optional Windows logon autostart + watchdog |

## Data sources

| Agent | Path (default) | Override |
|---|---|---|
| Claude Code | `~/.claude/projects/**/*.jsonl` | `--projects-dir` / `projectsDir` |
| OpenAI Codex CLI | `~/.codex/sessions/**/*.jsonl` | `--codex-dir` / `codexDir` |
| Google Antigravity | `~/.gemini/antigravity/brain/*/.system_generated/logs/transcript.jsonl` | `--antigravity-dir` / `antigravityDir` |
| opencode | `~/.local/share/opencode/opencode.db` (needs a Node version with `node:sqlite`) | `opencodeDb` in `config.json` |
| Ollama | `server*.log` in Ollama's log folder; parsed calls are kept in `ollama-history.jsonl` because Ollama rotates its logs | |

Claude Code records are deduplicated by `message.id:requestId` (streamed chunks of one reply become one call, keeping the largest output count). Cache writes are split into 5-minute and 1-hour buckets. Records that are not priced assistant turns, malformed lines and unknown record types are skipped, never fatal.

Chats opened in a parent workspace that work almost entirely inside one child repo are attributed to that child (at least 3 path hits, 75% of child hits and 60% of all workspace hits).

## Live server

```bash
node skills/usage-report/scripts/usage-live.mjs --open
node skills/usage-report/scripts/usage-live.mjs --demo --port 3858   # synthetic data
```

| Path | Payload |
|---|---|
| `/` | 3D summary: a tower per day |
| `/detail`, `/detail?view=notes` | Full dashboard on one screen, with an optional 3D comb; project notes |
| `/classic`, `/usage`, `/brain` | Classic dashboard: overview, telemetry, docs (~78 KB); data is fetched separately |
| `/?mini=1` | Stand-alone 1-line strip (~2.6 KB) + `/api/mini` (~0.2 KB) |
| `/api/data` | Aggregated rows and summary |
| `/api/grid` | Day x hour buckets |
| `/api/local` | Ollama models, live state and history |
| `/api/limits` | Remaining subscription limits; off until switched on in the page |
| `/api/brain?lite=1` | Project Brain index without document bodies; the full `/api/brain` is fetched only when the Brain view opens |
| `/events` | SSE: `delta` (only changed rows), `brain` (docs changed), `full`; `/events?mini=1` sends `mini` |
| `/api/health` | `{ ok, ready, pid, port, files, pricesLastVerified }` |

### Flags and config

`--port`, `--host` (default `127.0.0.1`), `--allow-host <name>`, `--open`, `--projects-dir`, `--codex-dir`, `--antigravity-dir`, `--repos a,b`, `--interval <ms>` (default 2000), `--out-dir` (report), `--demo`, `--config <file>`, `--help`.

Persistent settings: `config.json` in `%APPDATA%\usage-report\` (Windows), `~/Library/Application Support/usage-report/` (macOS) or `$XDG_CONFIG_HOME/usage-report/` (Linux):

```json
{ "port": 3847, "host": "127.0.0.1", "repos": ["/path/to/repo"], "projectsDir": null, "intervalMs": 2000 }
```

Reports and `usage-summary.json` go to `%LOCALAPPDATA%\usage-report\`, `~/Library/Application Support/usage-report/` or `$XDG_DATA_HOME/usage-report/`. If a v0.1 `~/claude-usage/` folder exists, `usage-summary.json` is also written there for the optional `usage-line` mod.

### Security

- Binds `127.0.0.1` unless `--host` says otherwise (a warning is printed for non-loopback addresses).
- Requests whose `Host` header is not `localhost`, `127.0.0.1`, `[::1]` or an `--allow-host` name get HTTP 403, which blocks DNS-rebinding attacks from web pages.
- Only `GET`/`HEAD`; `X-Content-Type-Options`, `Referrer-Policy` and `X-Frame-Options` headers are set.

### Performance (measured 2026-12-12, 1.6 GB of Claude Code logs, 107 files, Windows 11, Node 24)

| | v0.1 | v0.2 |
|---|---|---|
| Steady-state CPU while agents are writing logs | 96.7% of one core (re-parsed every log on each change) | 2.8% of one core (reads appended bytes only) |
| One full parse (cold start or static report) | 11.2 s CPU | 8.6 s CPU |
| Memory (working set) | 350 MB | 104 MB |
| `/` page | 5.28 MB | 78 KB |
| `/?mini=1` | 5.28 MB | 2.6 KB (+0.2 KB `/api/mini`) |
| First SSE message | 5.24 MB | 13 B (`retry`), then ~1 KB `delta` events |
| Brain data on the overview | 5.2 MB (all document bodies) | 197 KB (`?lite=1`) |

Totals (calls, tokens, cost) are identical between v0.1 and v0.2 on the same logs.

## Pricing

See [skills/usage-report/references/pricing.md](../skills/usage-report/references/pricing.md). Unknown models are shown as **unpriced** with a "+N unpriced" badge on the cost total; they are never silently counted as $0 or priced by a shorter prefix.

## Project Brain board

`skills/project-brain/scripts/project-brain-board.js` builds a static HTML board across repos, discovering memory in three tiers: structured Project Brain (`docs/journal`, `docs/decisions`, `docs/bugs`, `docs/plan/STATUS.md`), `obra/superpowers` specs and plans, and any repo's `AGENTS.md`, `CLAUDE.md`, `*PLAN*`, `*STATUS*`, `adr/`, `notes/`, `docs/` (optional `.brain.json` folder map). It stops at nested `.git` boundaries and auto-discovers depth-1 child repos.

```bash
node skills/project-brain/scripts/project-brain-board.js /path/to/repo --out .local/board.html
node skills/project-brain/scripts/project-brain-board.js /path/to/repo --no-usage --out board-public.html
```

## Autostart

[skills/usage-report/references/autostart.md](../skills/usage-report/references/autostart.md): Windows Task Scheduler (bundled installer + watchdog), macOS launchd, Linux systemd user service.
