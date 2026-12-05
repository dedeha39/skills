# <Project name>: Claude Code entry point

This file mirrors `AGENTS.md` for Claude Code sessions. Keep rules and pointers aligned with `AGENTS.md`.

**Resuming? Read `docs/plan/STATUS.md` first** (current milestone, open assumptions to verify, next steps, known gaps), then `docs/plan/owner-preferences.md` and the newest file in `docs/journal/`.

## Where things are

- `GLOSSARY.md`: shared domain vocabulary across chat, docs, and code.
- `docs/journal/`: append-only daily logs (`YYYY-MM-DD.md`) with real command outputs.
- `docs/decisions/`: numbered ADRs (`NNNN-title.md`). Superseded ones stay.
- `docs/bugs/`: numbered bug postmortems (`NNNN-title.md`) naming the guarding test.
- `docs/research/`: sourced notes with DOI / PMID / URL citations.
- `docs/plan/`: `STATUS.md`, `BACKLOG.md`, `owner-actions.md`, `owner-requests.md`, `owner-preferences.md`.

## Working rules (binding)

1. **Zero guessing — run it and look.** Record commands and outputs in `docs/journal/`. Tag claims **seen**, **tested**, or **read**. Track unverified assumptions in `STATUS.md`.
2. **Everything non-trivial gets a test**, and every fixed bug gets a guarding regression test.
3. **Never erase a mistake.** Strike through (`~~old~~`) and add what is true now with the date.
4. **Sourced claims only** (DOI / PMID / URL).
5. **Creative & adaptive freedom:** never let templates stifle cleaner solutions or stronger native capabilities.
6. **Privacy guard:** run `node scripts/check-private.js` via `.githooks/pre-commit`; never use `--no-verify`.

## Commands

- Typecheck: `<typecheck command>` · Lint: `<lint command>` · Tests: `<test command>`
- Privacy guard: `node scripts/check-private.js`
- Project Brain Board: `node scripts/project-brain-board.js --out .local/project-brain-board.html`
