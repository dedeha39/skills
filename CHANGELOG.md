# Changelog

All notable changes to this repository. Versions follow [Semantic Versioning](https://semver.org/); skill versions live in each `SKILL.md` (`metadata.version`) and in `.claude-plugin/marketplace.json`.

## [Unreleased]

### Added
- `agentic-calis` 0.1.0: new skill to run a project with several agents. Roster discussion first, a local trial on 1-2 tasks, then GitHub. `agentic.mjs` gives each agent a git worktree and a file section, tests every merge, tags `working-NNN` versions and rolls back without rewriting history. Pushing is off by default.
- `swarm-view` 0.3.0: new main page, a 3D beehive (three.js, included in the skill, no CDN). Cells are agents, height is output tokens, fill is status, messages are bees; with replay, feed, members, agent detail, English and Turkish. The four-tab view moved to `/classic`.
- `usage-report` 0.3.0: two new live pages. `/` is a 3D summary (a tower per day, each cube a fixed amount of money, colour = model). `/detail` puts everything the classic dashboard has on one screen on a desktop, with no page scrolling: cost, tokens and calls are the tabs of the chart (by project, model or agent, or as a 3D comb), the 12-week calendar, busiest day, streak, models and hours stay in view, tables have CSV, and each project's notes open from the project list. Ctrl+K search, a picture to share, light and dark. English and Turkish. The classic dashboard moved from `/` to `/classic`; `/usage` and `/brain` are unchanged.
- `usage-report`: opencode, Antigravity CLI/IDE and local Ollama usage.
- `usage-report`: optional remaining 5-hour and weekly limits. Off by default; when the user turns it on, the local Claude Code and Codex logins are sent to `api.anthropic.com` and `chatgpt.com` only.
- `usage-report`: prices for Claude Opus 5.6, Claude Sonnet 5.6 and Gemini Helium.

### Fixed
- `swarm-view`: a session that another session started (a side session, usually in its own worktree) was listed as a separate project. It is now an agent in the hive of the session that started it, with its brief, reports, plan and tokens, and is indented under it in the session list. It can still be opened on its own.
- `swarm-view`: notes the app puts in front of a message are no longer shown as the user's words.
- `usage-report`: work in a Claude Code worktree is counted under its project instead of a separate "(worktree)" project. This also changes past days.
- `swarm-view`: the plan progress follows `update_plan` calls that only move steps (`advance`, `done`, `start`) and the final `wrap_up`. It used to stay at the first step.

## [0.2.0] - unreleased

### Added
- `swarm-view` skill: local read-only live viewer of a Claude Code coordinator and its subagents (Overview, Board, Members, Graph), with `--demo` mode.
- `.claude-plugin/marketplace.json` (`dedeha39-skills`): one plugin per skill, so `/plugin install usage-report@dedeha39-skills` works.
- CI (`.github/workflows/validate.yml`): SKILL.md frontmatter and marketplace validation, privacy check, syntax checks, `node --test` on Linux/Windows/macOS with Node 18 and 22.
- `usage-report`: `prices.json` with `lastVerified` and a source URL per model (verified 2026-12-12 against the official Anthropic, Google and OpenAI pricing pages); optional `prices.local.json` override; long-context tiers (Claude Haiku 5.5, Gemini 3.1 Pro).
- `usage-report`: flags `--host`, `--open`, `--projects-dir`, `--codex-dir`, `--antigravity-dir`, `--interval`, `--demo`, `--config`, `--allow-host`, `--help`; per-user `config.json` (Windows, macOS and Linux locations).
- `usage-report`: macOS/Linux launchers (`usage-live.sh`, `usage-report.sh`), `usage-live.ps1`, autostart docs for Task Scheduler, launchd and systemd.
- `usage-report`: `--demo` mode with synthetic logs and repos; README screenshots are taken from it.
- Tests for the incremental parser (partial lines, CRLF/UTF-8, truncation, dedup by `message.id:requestId`, 5m/1h cache-write split), price lookup and unknown models, SSE deltas, Host guard, config, and demo-mode smoke tests of both live servers.
- `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `AGENTS.md`, issue and PR templates, `scripts/validate-skills.mjs`, root `scripts/check-private.js`.

### Changed
- `swarm-view`: model chips show the name and version (`claude-sonnet-5-5` → "Sonnet 5.5"); a requested alias such as `sonnet` gets the version seen in the transcript. Effort shows "default · <observed>" when the Agent call set none.
- `swarm-view`: Claude Code only, documented. Codex CLI and Antigravity were checked against real local files: no adapter yet (see `skills/swarm-view/README.md`). README has swarm-view screenshots and an agent compatibility table.
- Skills are self-contained: `usage-report` scripts moved to `skills/usage-report/scripts/`, `project-brain-board.js` to `skills/project-brain/scripts/`. `SKILL.md` files reference them via `${CLAUDE_SKILL_DIR}`. `npx skills add dedeha39/skills --skill usage-report` now installs a working skill.
- `usage-live`: incremental collection. Each log is tracked by `{offset, size, mtime, head}` and only appended bytes are parsed; truncated or replaced files are re-read. Steady-state CPU on a 1.6 GB log set dropped from ~97% of a core to ~3%.
- `usage-live`: static HTML page + `/api/data` + SSE `delta` events instead of embedding all data (and all Project Brain documents) in every page and SSE message. `/` went from 5.3 MB to 78 KB, `/?mini=1` from 5.3 MB to 2.6 KB; full Brain documents load only in the Brain view.
- Models without a price are reported as "unpriced" (badge on totals, listed in the subtitle, `priced` column in the CSV) instead of $0. Model ids are normalised (dated snapshots, Bedrock/Vertex forms, `[1m]`, effort suffixes) without ever pricing a newer model by a shorter prefix.
- `SKILL.md` frontmatter: `license`, `compatibility`, `metadata.version`; descriptions lead with trigger phrases.
- README rewritten (install tabs, skill table, privacy statement); details moved to `docs/`.
- `install.ps1 -InstallScripts` copies the new layout into `%USERPROFILE%\claude-usage\` and keeps v0.1 autostart entries working; `install-autostart.ps1 -Repos` writes `config.json`.

### Security
- `usage-live` rejects requests whose `Host` header is not a loopback name (DNS-rebinding guard), allows only GET/HEAD and sends basic hardening headers. It still binds `127.0.0.1` by default and warns when bound elsewhere.

### Removed
- Unverified prices for `gpt-5`, `gpt-5-mini`, `gpt-5-codex`, `gpt-5.2-codex`, `codex-mini-latest`, `o3`, `o4-mini`, `gemini-2.5-pro`, `gemini-2.5-flash` (not on the current official pages; add them to `prices.local.json` if needed).

## [0.1.0] - 2026-12-05

- First public version: `project-brain`, `session-close`, `usage-report` (static report + live server), Windows autostart, Project Brain board.
