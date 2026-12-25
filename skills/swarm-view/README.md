# swarm-view

A local, live "Swarm" viewer for Claude Code multi-agent sessions: one coordinator conversation and its subagents, drawn as a 3D beehive.

![Hive](docs/screenshots/hive.jpg)

- The dark cell in the middle is the coordinator. Every subagent is a cell around it, in the order they started.
- A session that the coordinator started as a session of its own (in its own worktree, for example) is a cell too. Its panel has a button that opens that session on its own, and the session list shows it under its parent.
- Cell height is output tokens. The fill is the status: orange running, cream done, low amber waiting, red failed.
- Every message is a bee flying from sender to receiver. **Watch from the start** replays the whole session.
- Scroll to zoom, drag to turn, click a cell for its brief, report, files and tools. English and Turkish.

| Agent detail | Feed | Members |
|---|---|---|
| ![Agent detail](docs/screenshots/hive-agent.jpg) | ![Feed](docs/screenshots/hive-feed.jpg) | ![Members](docs/screenshots/hive-members.jpg) |

## Classic view

The earlier dashboard with four tabs (**Overview**, **Board**, **Members**, **Graph**) is still at `/classic`.

![Overview](docs/screenshots/overview.png)

| Board | Members |
|---|---|
| ![Board](docs/screenshots/board.png) | ![Members](docs/screenshots/members.png) |

| Graph (hive) | Graph (mentions) |
|---|---|
| ![Graph](docs/screenshots/graph.png) | ![Graph mentions](docs/screenshots/graph-mentions.png) |

*The screenshots show the built-in `--demo` session. All its data is fictional.*

## Features

- **Nothing to install.** One Node file (`scripts/swarm-live.mjs`, Node 18+) serves the page from `scripts/ui/`. three.js r180 (MIT) and the Archivo font (OFL) are included in `scripts/ui/vendor/` with their licences. No CDN, no build step.
- **Local and read-only.**
  - It binds to `127.0.0.1` by default and refuses requests whose Host header isn't a loopback name (DNS-rebinding guard).
  - A strict CSP stops the page from loading anything that isn't on the server itself.
  - It never writes to `~/.claude`.
- **Live.** It watches the session files (`fs.watch` plus a 5 s stat poll fallback), parses new bytes incrementally from a stored offset, and pushes deltas over Server-Sent Events. Updates are debounced to at most one per second.
- **Handles big sessions.** Files are read in 4 MB chunks and the server yields between chunks. Bookkeeping records are skipped before `JSON.parse`. A 1 GB transcript opens in about 7 s, and after that only new bytes are read. A partially written last line is left for the next read.
- **Robust.** Unknown record types, missing fields, truncated or garbled lines and broken `meta.json` files are skipped, never fatal. This was fuzz-tested.

## Install as a skill

Copy this folder to `~/.claude/skills/swarm-view/` (or into a plugin's `skills/` directory). Then ask Claude "show my subagents" or "swarm view". You can also run it directly:

```bash
node scripts/swarm-live.mjs --open          # all platforms
scripts/swarm-live.sh                        # macOS / Linux: background + open browser
scripts\swarm-live.cmd                       # Windows: hidden background + open browser
node scripts/swarm-live.mjs --demo --open    # fictional demo session
```

| Flag | Env | Default |
|---|---|---|
| `--port N` | `SWARM_PORT` | `3848` |
| `--host H` | `SWARM_HOST` | `127.0.0.1` (non-loopback prints a warning) |
| `--projects-dir DIR` | `SWARM_PROJECTS_DIR` | `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects`) |
| `--open` | | open the browser |
| `--demo` | | built-in synthetic session; reads no files |

The launchers pass any extra arguments through. Logs go to `$TMPDIR/swarm-live.log` or `%TEMP%\swarm-live.log`. To stop it, press Ctrl+C in a foreground terminal or end the PID shown at `/api/health`.

## Endpoints

| Path | What |
|---|---|
| `/` | Hive UI. Pick a session with `?s=<project-dir>/<session-id>`; with none, it opens the newest session that has subagents. |
| `/classic` | Four-tab UI. Takes the same `?s=`; a hash such as `#graph-mentions` opens a tab or mode directly. |
| `/ui/…` | The hive's own scripts, styles and fonts |
| `/events?s=…` | SSE: `snap`, then `delta` (new posts plus current agents, plan and asks), `progress` while loading, and `tick` every 30 s. Statuses are re-pushed when they change with time. |
| `/api/session?s=…` | Full JSON snapshot |
| `/api/agent?s=…&id=…` | One agent's brief, report, files and tool counts |
| `/api/sessions` | Sessions across projects, newest first |
| `/api/health` | `{ok, pid, port, demo}` |

## Where the data comes from

Transcripts are read from `<projects>/<project-dir>/<session-id>.jsonl` (the coordinator) and `<projects>/<project-dir>/<session-id>/subagents/agent-<id>.jsonl` plus `agent-<id>.meta.json` (each subagent).

| UI | Records |
|---|---|
| Title | `custom-title.json` or a `custom-title` record, otherwise the first human message |
| Live dot | The main transcript changed in the last 2 minutes |
| Goal, "N of M tasks done" | Latest `mcp__ccd_turn__update_plan` or `TodoWrite` items, moved on by later `advance` / `done` / `start` calls and by `wrap_up`. The "Request" line is the last human message before the first agent launch. |
| Needs you | The latest `mcp__ccd_turn__wrap_up` that has an `ask`, plus `AskUserQuestion` calls without a tool_result. They stay pending until the next user turn with `origin.kind: "human"`. Task notifications, hand-backs and the wrap_up's own tool_result don't count as answers. |
| Agents | `meta.json` (description, agentType, model, effort, requestShape, toolUseId). The `Agent` tool_use input and its tool_result (`toolUseResult.agentId`, `resolvedModel`). From the agent's transcript: tool calls, `message.usage` (once per message id), Write/Edit paths plus shell redirect targets, last activity, and its own plan for the progress bar. |
| Model / effort chips | Model ids are shown as a name and version (`claude-sonnet-5-5` → "Sonnet 5.5", `claude-3-5-haiku-20241022` → "Haiku 3.5"); unknown ids are shown verbatim and the raw id is in the tooltip. A requested alias such as `sonnet` gets the version observed in the transcript. Otherwise it is what the Agent call requested. When nothing was requested, the model observed in the transcript is shown marked "obs", and effort shows "default · <observed per-turn effort>". |
| Status | **done**: `SubagentHandback`, an `[Subagent hand-back]` agent-message, a completed task-notification or a completed foreground Agent result. **failed**: a failed/killed/stopped notification or `TaskStop`. **waiting**: an interim "waiting on background work" notification, or idle. **running**: the transcript was written in the last 3 minutes. "· resumed" means the agent did more work after handing back. |
| Board | Agent prompts (briefs), `SendMessage` in both directions, hand-backs (deduplicated across the peer message, queued_command and SubagentHandback records), agent `<task-notification>`s, human turns, and the coordinator's asks |
| Graph | Workstreams group agents by description (a shared `Prefix: …` forms one group; web-fetch helpers go to "Other"). Replay steps through posts from 30 minutes before the first agent launch. Agents not yet started are dimmed, and statuses are shown as of the scrubbed time. Mentions draws one arrow per sender → receiver pair. |

## Agent support: Claude Code only, for now

The viewer understands Claude Code's on-disk layout: one coordinator transcript plus `subagents/agent-<id>.jsonl` and `.meta.json` files linked by tool-use ids. Other agents were checked against their real local files (structure only) and their docs:

- **OpenAI Codex CLI.** Sessions are rollout JSONL files under `~/.codex/sessions/YYYY/MM/DD/`, one per session, with `session_meta`, `turn_context` and token-count events (that is what `usage-report` parses). None of the event types `usage-report` knows links one session to a parent or carries agent-to-agent messages. The test machine had no Codex session logs, so nothing beyond that could be checked. **No adapter.** One would need a documented parent/child link between sessions, or a subagent event type.
- **Google Antigravity.** Each conversation has `~/.gemini/antigravity/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` (steps with `source`, `type`, `status`, `created_at`, `model`, token counts and `tool_calls`) and `messages/<id>.json` (`sender`, `recipient`, a title, content, and the originating tool such as `invoke_subagent`, `send_message` or `swarm`, plus `rootConversationId`). The swarm sidecar's event files carry `parentConversationId`, `rootConversationId`, `nestingDepth` and a `subagentSpec`. That is enough for a future adapter. The conversation stores themselves are SQLite (`conversations/<id>.db`) or protobuf (`.pb`), which a zero-dependency Node 18 script cannot read, so the adapter would rely on the JSON files only. **Not built yet.** Antigravity also has its own built-in Swarm view.

You can still run the skill from Codex or Antigravity; it will show your Claude Code sessions.

## Known gaps

- Files written by scripts the agents run (python, node) aren't attributed. Only Write/Edit and shell `>`/`tee`/`Set-Content` targets are.
- Main-transcript `subagent_file_changes` records don't name the agent, so they aren't used.
- "Waiting" can't tell an agent blocked on a long monitor apart from a stalled one.
- An ask answered outside chat (no new human message) stays pending.
- Token counts aren't priced.
- The record format is internal to Claude Code and may change. Unknown records are ignored, so a format change can blank a field but won't crash the viewer.
- Tested on Windows 11 with Node 24. The code avoids newer APIs so it should run on Node 18+, but it hasn't been run on 18, macOS or Linux yet.
