---
name: session-close
description: Use at the end of a work session, before switching models, or when the user says "wrap up", "close the session", "end of day" or "log what we did". Runs the Project Brain closure checklist - appends today's work and real command outputs to docs/journal/, writes numbered ADRs and bug postmortems, updates STATUS.md with open assumptions to verify, syncs GLOSSARY.md and owner preferences, runs the privacy check and optionally refreshes the HTML board.
license: MIT
compatibility: Any agent that can read and write files and run git. Works best in repos set up with the project-brain skill.
metadata:
  version: "0.2.0"
  author: dedeha39
---

# Session Close

Never finish a working session leaving decisions, measurements, or assumptions trapped in chat history. Complete these steps in order:

1. **Daily journal (`docs/journal/YYYY-MM-DD.md`):**
   - Append to today's file (never delete or rewrite earlier text; strike through `~~old~~` corrections with the date).
   - Record what was asked, what changed, what was tried and dropped, and exact commands + real outputs. Tag every claim **seen**, **tested**, or **read**.
2. **Decisions (`docs/decisions/NNNN-title.md`):**
   - Write a numbered ADR for every meaningful technical, scope, or architecture decision (context, options considered, decision, consequences). Mark superseded ADRs `Superseded by NNNN`.
3. **Bugs (`docs/bugs/NNNN-title.md`):**
   - For every non-trivial bug fixed, document symptom, root cause, fix, and the exact guarding test that fails without the fix.
4. **Status & open assumptions (`docs/plan/STATUS.md`):**
   - Update the top `Resume here (YYYY-MM-DD)` block: current milestone, baseline (`typecheck / lint / tests / CI`), next 2–3 steps, and **Assumptions to verify** (every unverified assumption so the next session checks it before building further).
5. **Domain & owner continuity:**
   - Add newly agreed domain terms to `GLOSSARY.md`.
   - Record standing preferences in `docs/plan/owner-preferences.md` and direct requests in `docs/plan/owner-requests.md`.
6. **Privacy & git hygiene:**
   - Run `node scripts/check-private.js` (if present) and `git status`. Confirm zero leaked private terms, OS usernames, or secrets. Commit clean, themed files (never `--no-verify`).
7. **Visual board & handoff (optional):**
   - Refresh the offline board when helpful: `node scripts/project-brain-board.js --out .local/project-brain-board.html`.
   - Keep full handoffs in `docs/plan/HANDOFF-YYYY-MM-DD.md` (single source of truth) and append a concise 2–3 line `## Handoff` pointer at the bottom of `docs/journal/YYYY-MM-DD.md` (linking the handoff file and next goal, without duplicating the whole handoff).
