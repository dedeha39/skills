# AGENTS.md

Instructions for AI coding agents working in this repository.

## What this repo is

A monorepo of self-contained agent skills (`skills/<name>/SKILL.md` + `scripts/`, `references/`, `assets/`) published via the skills CLI and the Claude Code plugin marketplace (`.claude-plugin/marketplace.json`). Zero runtime dependencies; Node.js 18+.

## Commands

```bash
node scripts/validate-skills.mjs      # frontmatter + marketplace consistency
node scripts/check-private.js         # privacy guard; must pass before every commit
node --test tests/*.test.mjs          # tests (synthetic data only)
node skills/usage-report/scripts/usage-live.mjs --demo --port 3858   # try the dashboard safely
```

## Rules

- Keep each skill self-contained; never make a skill depend on files at the repo root. Root `scripts/usage-*.mjs` and `tools/project-brain-board.js` are v0.1 compatibility shims only.
- No dependencies, no CDNs, no outbound network calls. Servers bind `127.0.0.1` and keep the Host-header guard.
- Never commit personal names, OS usernames, absolute home paths, real logs/transcripts, tokens or secrets. Use `%USERPROFILE%` / `~` in docs. Screenshots only from `--demo`.
- Prices: only from official provider pages, with `source` and `lastVerified` in `prices.json`. Unknown models stay unpriced.
- Record decisions in `docs/decisions/NNNN-*.md` and work logs in `docs/journal/YYYY-MM-DD.md` (append-only).
- Update `CHANGELOG.md` for user-visible changes. Never use `--no-verify`.
