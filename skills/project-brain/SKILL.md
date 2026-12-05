---
name: project-brain
description: Set up and maintain persistent, app-independent repository memory (AGENTS.md, CLAUDE.md, GLOSSARY.md, append-only daily journals, numbered ADRs, regression-guarded bug logs, cited research, STATUS with open assumptions, portable owner preferences, privacy pre-commit guard, and local HTML board) for any coding, data, or research project. Use when starting any project, resuming ("where were we"), logging decisions or bugs, or ensuring knowledge survives lost chats and model switches.
---

# Project Brain (App-Independent Repository Memory)

A chat is ephemeral; a repository is durable. Everything a fresh session, new model, or teammate needs lives on disk in English inside predictable paths. Start by scaffolding `assets/templates/` into the project (never overwriting existing files).

> **How the 3 skills differ:** `project-brain` defines the **on-disk memory schema**; `session-close` runs the **end-of-session closure ritual**; `usage-report` collects **Claude Code + Antigravity token & spend telemetry**. Together they power the Unified Command Center (`tools/project-brain-board.js` static HTML and `http://localhost:3847` live SSE server). Pass `--no-usage` to `project-brain-board.js` when generating a shareable board without local cost figures.

## Layout

```text
AGENTS.md / CLAUDE.md          Entry point: binding rules, commands, pointers (read first)
GLOSSARY.md                    Shared domain vocabulary across chat, docs, and code
scripts/
  check-private.js             Pre-commit privacy & OS-username leak scanner
  project-brain-board.js       Zero-dependency HTML dashboard generator
.githooks/pre-commit           Runs privacy guard (plus project typecheck/lint/tests)
docs/
  journal/YYYY-MM-DD.md        Append-only daily log: actions, commands, real outputs, lessons
  decisions/NNNN-title.md      Numbered ADRs (context, options, decision, consequences)
  bugs/NNNN-title.md           Bug postmortems (symptom, root cause, fix, guarding test)
  research/                    Sourced notes (DOI / PMID / URL required for factual claims)
  plan/
    STATUS.md                  Current state, baseline, next steps, and Assumptions to verify
    BACKLOG.md                 Permanent numbered items (struck through with date when done)
    owner-actions.md           Actions only the owner can take
    owner-requests.md          Permanent log of direct owner requests (R1, R2 …)
    owner-preferences.md       Portable standing preferences across models/chats (P1, P2 …)
```

For visual, UI, or animation iteration branches, keep `FEEDBACK.md` (owner feedback per round), `PROGRESS.md`, `TEMPLATE.md` (learned visual rules), and versioned outputs under `history/`.

## Hard lines vs. creative freedom

- **Zero guessing — run it and look:** Every claim needs a command, test, or measurement recorded in `docs/journal/YYYY-MM-DD.md` and tagged **seen**, **tested**, or **read**. Any assumption not yet verified must be listed under **Assumptions to verify** in `docs/plan/STATUS.md` and verified at the earliest step.
- **Never erase a mistake:** Strike through (`~~old~~`) what turned out wrong and add what is true now with the date. Superseded ADRs stay marked `Superseded by NNNN`.
- **One decision, one ADR:** Record any choice that would surprise a future reader in `docs/decisions/NNNN-title.md`.
- **Every serious bug gets a file and a guarding test:** `docs/bugs/NNNN-title.md` names the regression test that prevents it from returning.
- **Sourced facts only:** Domain, scientific, legal, or financial claims require a verifiable citation (DOI / PMID / URL) in `docs/research/`.
- **Creative freedom:** Structure prevents lost work—never let templates stifle cleaner engineering, simpler solutions, or stronger native host capabilities.

## Privacy guard

- Never commit personal names, OS usernames or absolute user paths (use `%USERPROFILE%` or repo-relative paths), secrets, or files the owner shared as private chat context.
- Enable hooks on clone: `git config core.hooksPath .githooks`, keep custom blocked terms in git-ignored `.private-terms.local`, and never pass `--no-verify`.

## Resuming & closing a session

1. **Start:** Read `AGENTS.md` (or `CLAUDE.md`), `docs/plan/STATUS.md` (especially **Assumptions to verify**), `docs/plan/owner-preferences.md`, and the newest `docs/journal/` entry. Run the baseline checks and log them at the top of today's journal.
2. **Close:** Run `session-close` before ending a session or switching models so today's journal, ADRs, bug logs, `STATUS.md`, privacy checks, and optional board refresh are complete.
