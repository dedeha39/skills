# <Project name>: agent entry point

This file is the first thing any session reads (Antigravity, Claude Code, Codex, Cursor, OpenCode). It points at the project's durable memory in `docs/`.

**Resuming? Read `docs/plan/STATUS.md` first** (current milestone, open assumptions to verify, next steps, known gaps), then `docs/plan/owner-preferences.md` and the newest file in `docs/journal/`.

## Where things are

- `GLOSSARY.md`: shared domain vocabulary across chat, docs, and code.
- `docs/journal/`: one file per working day (`YYYY-MM-DD.md`), append-only. Actions, commands, real outputs, lessons.
- `docs/decisions/`: Architecture Decision Records (`NNNN-title.md`), numbered. Superseded ones stay.
- `docs/bugs/`: one file per serious bug (`NNNN-title.md`): symptom, root cause, fix, guarding test.
- `docs/research/`: sourced technical, scientific, or domain research (DOI / PMID / URL required).
- `docs/plan/`: `STATUS.md`, `BACKLOG.md`, `owner-actions.md`, `owner-requests.md`, `owner-preferences.md`.

## Hard lines (binding, never relaxed)

1. **Zero guessing — run it and look.** Every claim needs a command, test, or measurement recorded in `docs/journal/`. Tag claims **seen**, **tested**, or **read**. List any unverified assumption in `docs/plan/STATUS.md` and verify it at the earliest step.
2. **Everything non-trivial gets a test**, and every fixed bug gets a guarding regression test before closing.
3. **Document as you go.** Log daily work, commands, real outputs, and decisions in `docs/journal/YYYY-MM-DD.md` and `docs/decisions/NNNN-*.md`.
4. **Never erase a mistake.** Strike through (`~~old~~`) what turned out wrong and add what is true now with the date.
5. **Claims must be sourced** (scientific, legal, financial, benchmark). No verifiable source -> not shipped.
6. **Chat in the owner's language; code, comments, commits, and repository docs in English.**

## Creative & adaptive freedom

- Structure protects memory and quality—**never** let checklists stifle cleaner engineering, simpler solutions, or stronger native host tools.

## Privacy guard

- No personal names, OS usernames or absolute user paths (use `%USERPROFILE%` or repo-relative paths), secrets, or files shared privately in chat.
- New clone: `git config core.hooksPath .githooks`, copy `.private-terms.local.example` to git-ignored `.private-terms.local`.
- Check: `node scripts/check-private.js`. Never bypass hooks (`--no-verify`).

## Commands

- Typecheck: `<typecheck command>`
- Lint: `<lint command>`
- Tests: `<test command>`
- Privacy guard: `node scripts/check-private.js`
- Project Brain Board: `node scripts/project-brain-board.js --out .local/project-brain-board.html`

## Skills

Use `project-brain` at session start and `session-close` before ending a session or switching models.
