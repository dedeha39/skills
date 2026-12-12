# Installing and upgrading

## Fresh install

| Agent | Command or folder |
|---|---|
| Any (skills CLI) | `npx skills add dedeha39/skills [--skill <name>]` |
| Claude Code plugin | `/plugin marketplace add dedeha39/skills`, then `/plugin install <name>@dedeha39-skills` |
| Claude Code (manual) | copy `skills/<name>/` to `~/.claude/skills/` or `<project>/.claude/skills/` |
| Codex CLI | copy to `~/.codex/skills/` or `<project>/.agents/skills/` |
| Antigravity | copy to `<project>/.agents/skills/` or `~/.gemini/config/skills/` |
| Windows helper | `.\install.ps1 -Target All [-Project <dir>] [-Skills a,b]` (targets: Claude, Codex, Antigravity, All) |

Each skill folder is self-contained: `usage-report/scripts/` has the collector, server, price table and launchers; `project-brain/scripts/` has the board generator and `project-brain/assets/templates/` the files it scaffolds (`.\install.ps1 -Templates <repo>` copies them without overwriting).

Skill instructions reference their scripts as `${CLAUDE_SKILL_DIR}/scripts/...`. Agents that do not substitute that variable should use the `scripts/` folder next to `SKILL.md`.

## Upgrading from v0.1

What moved:

| v0.1 path | v0.2 path |
|---|---|
| `scripts/usage-report.mjs`, `scripts/usage-live.mjs` | `skills/usage-report/scripts/` (root files remain as shims) |
| `scripts/*.ps1`, `scripts/usage-live-hidden.vbs` | `skills/usage-report/scripts/windows/` |
| `tools/project-brain-board.js` | `skills/project-brain/scripts/project-brain-board.js` (root file remains as a shim) |
| `repos.json` next to the scripts | `config.json` in the user config dir (`repos.json` is still read) |
| hard-coded price table | `skills/usage-report/scripts/prices.json` (+ optional `prices.local.json`) |

If you installed with `install.ps1 -InstallScripts` (files in `%USERPROFILE%\claude-usage\`):

1. Pull the new version and run `.\install.ps1 -Target All -InstallScripts` again. It copies the new scripts (including `lib\` and `prices.json`) into `%USERPROFILE%\claude-usage\` and keeps flat copies of the Windows helpers, so an existing logon task keeps working.
2. Restart the server once so the new code is loaded: run `uninstall-autostart.ps1` then `install-autostart.ps1` from `%USERPROFILE%\claude-usage\windows\`, or end the old `node ... usage-live.mjs` process and let the watchdog restart it.
3. Optional: move the list in `repos.json` to `%APPDATA%\usage-report\config.json` as `{ "repos": [...] }` (`install-autostart.ps1 -Repos ...` now writes it there).

Behaviour changes to know about:

- Models without a verified price are now **unpriced** (listed, badge on totals) instead of using guessed rates. In v0.1 these had prices: `gpt-5`, `gpt-5-mini`, `gpt-5-codex`, `gpt-5.2-codex`, `codex-mini-latest`, `o3`, `o4-mini`, `gemini-2.5-pro`, `gemini-2.5-flash`; none of them is on the current official price pages. Add them to `prices.local.json` if you want them priced. `gpt-5.3-codex` changed from $1.25/$10 to the listed $1.75/$14.
- The static report now writes to the user data dir by default (use `--out-dir` for the old behaviour); `usage-report.cmd` opens it automatically.
- `/api/data` gained a `v` field; `/events` sends `delta` events instead of the whole payload. Custom clients that parsed the unnamed SSE `message` event should fetch `/api/data` and apply `delta` events (see `lib/delta.mjs`).
