---
name: swarm-view
description: Use when the user says "show my subagents", "what are my agents doing", "swarm view", "agent board", "open the swarm", "who is doing what", "show the coordinator and its agents", or asks to visualize, monitor or replay a Claude Code multi-agent session (a coordinator conversation with background subagents). Starts a local, zero-dependency, read-only live web viewer on http://127.0.0.1:3848 drawn as a 3D beehive: the coordinator is the middle cell, each subagent a cell around it (height = output tokens, fill = status), messages are bees, and a time bar replays the session. Feed is a searchable list of briefs, messages and reports; Members is a sortable table with model, effort, tools, files and tokens. The older four-tab view is at /classic. It reads ~/.claude/projects transcripts and never writes to them; it makes no network calls beyond localhost. Works on Windows, macOS and Linux with Node 18+.
license: MIT
compatibility: Node.js 18 or newer. Shows Claude Code sessions (~/.claude/projects) only; it can be started from Codex or Antigravity too, but their own sessions are not read yet. No network access needed.
metadata:
  version: "0.3.0"
  author: dedeha39
---

# Swarm view

A live view of a Claude Code multi-agent session, built from the local transcript files: the coordinator, its subagents, the messages between them, and what needs the user.

## Start it

1. Check whether it is already running:
   ```bash
   curl -fsS -m 1 http://127.0.0.1:3848/api/health
   ```
   A JSON reply with `"ok":true` means it is up: just give the user the URL.
2. Otherwise start it in the background (it keeps running after this turn):
   ```bash
   node "${CLAUDE_SKILL_DIR}/scripts/swarm-live.mjs" --open
   ```
   If `${CLAUDE_SKILL_DIR}` is not substituted (agents other than Claude Code), use the `scripts/` folder next to this file. Run that with the Bash tool's background option, not `&` inside a foreground command. If background runs aren't available, use the launchers: `scripts/swarm-live.sh` (macOS/Linux) or `scripts/swarm-live.cmd` (Windows). Both start the server detached and open the browser.
3. Tell the user the URL `http://127.0.0.1:3848/` and which session it shows. By default it shows the newest session that has subagents; the header has a session picker. To link a specific session use `/?s=<project-dir>/<session-id>`. The current session's id is the name of its transcript file under `~/.claude/projects/<project-dir>/`.

Requires Node.js 18 or newer (`node --version`). There is nothing to install.

## Options

| Flag | Env | Default | Meaning |
|---|---|---|---|
| `--port N` | `SWARM_PORT` | `3848` | Port |
| `--host H` | `SWARM_HOST` | `127.0.0.1` | Bind address. Keep loopback: transcripts contain prompts and code. |
| `--projects-dir DIR` | `SWARM_PROJECTS_DIR` | `~/.claude/projects`, or `$CLAUDE_CONFIG_DIR/projects` | Transcript root |
| `--open` | | off | Open the default browser |
| `--demo` | | off | Serve a built-in fictional session. Use it for screenshots and trying the UI; it reads no real data. |
| `--help` | | | Usage |

## What the user sees

The main page (`/`) is a 3D hive: the coordinator is the dark cell in the middle, each subagent is a cell around it (height = output tokens, fill = status: orange running, cream done, low waiting, red failed) and messages are bees. Scroll to zoom, drag to turn, click a cell for its brief, report and files; Feed and Members are the text views; the bottom bar replays the session. The older view described below is at `/classic`. If the browser has no WebGL, Feed and Members still work.

- **Overview**
  - Goal: the coordinator's current plan item, plus the request that started the swarm.
  - "N of M tasks done", from the coordinator's `update_plan`/`TodoWrite`.
  - A yellow **Needs you** card: pending `wrap_up` asks or `AskUserQuestion` calls not yet answered by a human message.
  - One thread card per subagent with status, model, effort, last activity and progress. Click a card for the brief, final report, files touched and tool counts.
- **Board**
  - `@coordinator → @agent` briefs (Agent prompts) and `SendMessage` posts.
  - `@agent → @coordinator` hand-back reports and status notifications.
  - `@human → @coordinator` messages.
  - Search and a filter by agent.
- **Members**: model as a name and version, e.g. "Sonnet 5.5" (requested on the Agent call, or observed in the transcript and marked "obs"), effort ("default · medium" when none was requested but turns ran at medium), type, start, duration, tool calls, files, status and tokens.
- **Graph**
  - A honeycomb: the coordinator in the centre, one hexagon per workstream, the border colour showing status.
  - Replay controls step through the posts over time.
  - Mentions mode draws arrows for who messaged whom.

Statuses:
- **running**: the agent's transcript was written in the last 3 minutes.
- **done**: it handed back. "· resumed" means it was messaged again afterwards.
- **waiting**: idle, or waiting on its own background work.
- **failed**: failed, killed or stopped.

## Agent support

It reads **Claude Code** transcripts only. Codex CLI and Antigravity sessions are not shown yet: the README explains what is missing. If the user asks about Codex or Antigravity agents, say so instead of pointing the viewer at their folders.

## Rules when using this skill

- Never bind to a non-loopback address unless the user explicitly asks; warn them that anyone on the network could then read their transcripts.
- Don't screenshot or share real sessions without the user's consent; use `--demo` for public screenshots.
- To stop it, end the `node` process. The PID is in `/api/health`. Ctrl+C works in a foreground terminal.

## Troubleshooting

- **Port in use**: another copy is probably running; check `/api/health` or use `--port`.
- **Empty view**: the session has no subagents, or `--projects-dir` points to the wrong place.
- **Large sessions**: a 1 GB transcript takes several seconds on first open; a progress bar shows while it loads. After that, only new bytes are read.

Details and the record-to-UI mapping are in the [README](README.md).
