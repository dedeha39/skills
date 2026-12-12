# 0002: Self-contained skill folders, incremental usage collector, verified price table

- **Date:** 2026-12-12
- **Status:** Accepted

## Context
`npx skills add dedeha39/skills --skill usage-report` installed only `SKILL.md`: the scripts lived at the repo root and the instructions pointed at a Windows-only `%USERPROFILE%\claude-usage` path. The live server re-parsed every log (1.6 GB on the owner's machine) whenever any log changed, which kept one CPU core near 100% while agents were working, and embedded all usage data plus every Project Brain document (about 5 MB) in each page and SSE message. Prices were a hard-coded table without sources, and unknown models silently cost $0.

## Options considered
1. Keep root scripts and add install steps to each `SKILL.md`.
2. Move every script into its skill folder, keep root shims for v0.1 users, and rebuild the collector to read only appended bytes, with a static page + JSON API + SSE deltas and a sourced `prices.json`.

## Decision
Option 2. Skills reference their files via `${CLAUDE_SKILL_DIR}`; `install.ps1 -InstallScripts` still fills `%USERPROFILE%\claude-usage\`. The collector tracks `{offset, size, mtime, head}` per file; a partial last line waits for the next pass; shrunk or replaced files are re-read. Prices come from official pages with a source URL and `lastVerified`; anything not matched exactly (or with effort/snapshot suffixes) is shown as unpriced.

## Consequences
- Easier: one-command installs work for any agent; CPU about 3% instead of about 97% of a core; pages 78 KB instead of 5.3 MB; honest cost totals.
- Harder: a `lib/` folder to keep in sync with the renderer's client code (delta keys); prices need periodic re-verification.
- Unverified legacy prices (older GPT/Gemini ids) were removed; users can re-add them in `prices.local.json`.
