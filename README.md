# dedeha39/skills

**Five small, self-contained agent skills that keep your project memory on disk, run several agents on one project without collisions and show what your AI coding agents cost, all local and with zero dependencies.**

[![validate](https://github.com/dedeha39/skills/actions/workflows/validate.yml/badge.svg)](https://github.com/dedeha39/skills/actions/workflows/validate.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-111111?style=flat-square)](LICENSE)
[![Skills: 5](https://img.shields.io/badge/Skills-5-111111?style=flat-square)](skills/)
[![Dependencies: 0](https://img.shields.io/badge/Dependencies-0-111111?style=flat-square)](skills/usage-report/scripts/)
[![Node 18+](https://img.shields.io/badge/Node-18%2B-111111?style=flat-square)](.github/workflows/validate.yml)
[![Works with](https://img.shields.io/badge/Works%20with-Claude%20Code%20%7C%20Codex%20%7C%20Antigravity%20%7C%20Cursor-111111?style=flat-square)](llms.txt)

![usage-report live dashboard (synthetic demo data)](docs/images/dashboard-overview.png)

<sub>Screenshot from `--demo` mode: all projects and numbers are synthetic.</sub>

## Install

**Any agent ([skills CLI](https://skills.sh)):**

```bash
npx skills add dedeha39/skills                      # all skills
npx skills add dedeha39/skills --skill usage-report # just one
```

**Claude Code plugin marketplace:**

```text
/plugin marketplace add dedeha39/skills
/plugin install usage-report@dedeha39-skills
```

Plugins: `project-brain`, `session-close`, `usage-report`, `swarm-view`, `agentic-calis`.

**Manual (Codex, Antigravity, Cursor, anything that reads `SKILL.md`):** copy a folder from [`skills/`](skills/) into your agent's skills directory, for example `~/.claude/skills/`, `~/.codex/skills/`, `<project>/.agents/skills/` or `~/.gemini/config/skills/`. Each folder carries its own scripts. On Windows, `.\install.ps1 -Target All` does the copy ([details](docs/install.md)).

## Skills

| Skill | What you get | Say something like | Needs |
|---|---|---|---|
| [`project-brain`](skills/project-brain/SKILL.md) | Repo memory that survives lost chats and model switches: AGENTS.md, daily journals, numbered ADRs, bug logs, STATUS with open assumptions, privacy pre-commit hook | "set up project memory", "where were we?" | any agent; Node 18+ for the hook and board |
| [`session-close`](skills/session-close/SKILL.md) | A closing checklist that writes the journal, ADRs, bug notes and STATUS before you leave | "wrap up the session" | any agent, git |
| [`usage-report`](skills/usage-report/SKILL.md) | Token usage and API-equivalent cost for Claude Code, Codex CLI, Antigravity, opencode and local Ollama models, per day, project, model and subagent; static report or live dashboard with a 1-line mini strip | "how much did I use Claude this week?" | Node 18+ |
| [`swarm-view`](skills/swarm-view/SKILL.md) | Live read-only 3D beehive of a Claude Code coordinator and its subagents, with feed, members and replay | "show my subagents" | Node 18+ |
| [`agentic-calis`](skills/agentic-calis/SKILL.md) | Several agents on one project: agree the roster, try it locally on 1-2 tasks, then GitHub. One git worktree and file section per agent; every merge is tested and tagged as a version to roll back to | "agentic çalış", "split this across agents" | Node 18+, git, an agent that can start subagents |

| Summary (`/`) | Detail (`/detail`) |
|---|---|
| ![Summary: a 3D tower of cubes per day](docs/images/usage-summary.jpg) | ![Detail: chart, tables, calendar, models and hours on one screen](docs/images/usage-detail.jpg) |

The classic dashboard (picture at the top) is at `/classic`:

| Telemetry | Mini strip | Project Brain docs |
|---|---|---|
| ![Telemetry](docs/images/dashboard-telemetry.png) | ![Mini strip](docs/images/dashboard-mini.png) | ![Brain](docs/images/dashboard-brain.png) |

### swarm-view

![swarm-view: a 3D beehive, the coordinator in the middle and one cell per subagent (synthetic demo data)](skills/swarm-view/docs/screenshots/hive.jpg)

| Agent detail | Feed | Members |
|---|---|---|
| ![swarm-view agent detail](skills/swarm-view/docs/screenshots/hive-agent.jpg) | ![swarm-view feed](skills/swarm-view/docs/screenshots/hive-feed.jpg) | ![swarm-view members](skills/swarm-view/docs/screenshots/hive-members.jpg) |

The classic four-tab view is at `/classic`:

| Overview | Board | Graph |
|---|---|---|
| ![Classic overview](skills/swarm-view/docs/screenshots/overview.png) | ![Classic board](skills/swarm-view/docs/screenshots/board.png) | ![Classic graph](skills/swarm-view/docs/screenshots/graph.png) |

<sub>From `swarm-view --demo`: a fictional session with six agents. Models are shown by name and version, e.g. "Sonnet 5.5".</sub>

## Agent compatibility

Every skill is a plain `SKILL.md` plus Node scripts, so any agent that loads skills can run it. The table shows what each skill can *see* in each agent.

| Skill | Claude Code | Codex CLI | Antigravity | Notes |
|---|---|---|---|---|
| `project-brain` | Yes | Yes | Yes | Writes `AGENTS.md` (read natively by Codex and Antigravity) and `CLAUDE.md`. The privacy guard is a git pre-commit hook, not an agent hook. |
| `session-close` | Yes | Yes | Yes | A plain checklist; needs git. |
| `usage-report` | Yes | Yes | Yes | Reads `~/.claude/projects`, `~/.codex/sessions` and `~/.gemini/antigravity/brain` (token counts only). The Codex parser is tested with synthetic records. |
| `swarm-view` | Yes | Runs, shows Claude Code sessions only | Runs, shows Claude Code sessions only | Codex logs have no known parent/child agent link. Antigravity's JSON files have one, but an adapter isn't built yet. See [swarm-view: Agent support](skills/swarm-view/README.md#agent-support-claude-code-only-for-now). |
| `agentic-calis` | Yes | Not tested | Not tested | The script is plain Node and git and is tested on its own; a full run with real subagents has not been done yet. |

- Skill instructions use `${CLAUDE_SKILL_DIR}/scripts/...`. Claude Code fills that in; other agents are told in each `SKILL.md` to use the `scripts/` folder next to it.
- No skill depends on Claude Code hooks. `claude-dev-mod/` is a separate, optional Claude Code desktop mod and is not part of any skill.

## Privacy

Everything runs on your machine. The dashboards bind `127.0.0.1`, reject foreign `Host` headers (DNS-rebinding guard), load nothing from CDNs and make no network requests, with one exception you have to turn on yourself: "Show remaining limits" in `usage-report` sends your local Claude Code and Codex logins to `api.anthropic.com` and `chatgpt.com` to read your limits. `usage-report` reads only token counts, model ids, timestamps and folder names from local logs, never prompt or reply text. `swarm-view` reads transcripts locally and never writes to them. `agentic-calis` runs `git push` to your own `origin`, only after you set `"push": true` for that project. Screenshots in this repo come from synthetic `--demo` data.

## More

- [usage-report in depth](docs/usage-report.md): live server, flags, config file, pricing, CPU and payload numbers, autostart
- [Installing and upgrading from v0.1](docs/install.md)
- [CHANGELOG](CHANGELOG.md) · [CONTRIBUTING](CONTRIBUTING.md) · [SECURITY](SECURITY.md)
- Building a whole app? See the companion pipeline [dedeha39/app-factory](https://github.com/dedeha39/app-factory).

Dollar figures are public API list-price equivalents, not invoices: on a subscription you pay the plan.

## License

[MIT](LICENSE)
