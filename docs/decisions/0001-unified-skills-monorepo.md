# 0001: Consolidate standalone skills into a single `dedeha39/skills` monorepo

- **Date:** 2026-12-05
- **Status:** Accepted

## Context
Standalone skills (`project-brain`, `session-close`, `usage-report`) were initially split across separate repositories (`project-brain-skill` and `claude-usage-board`), fragmenting GitHub stars, `skills.sh` installs, SEO/GEO discoverability, and maintenance. Meanwhile `app-factory` remains a cohesive 19-skill product-delivery pipeline.

## Options considered
1. Keep one GitHub repository per small skill.
2. Consolidate all standalone skills into a single `dedeha39/skills` monorepo while keeping `dedeha39/app-factory` as its own pipeline repository (2-repo architecture).

## Decision
Adopted Option 2 (`dedeha39/skills` + `dedeha39/app-factory`), and upgraded `usage-report` with a shared collector and real-time `usage-live.mjs` SSE server (`http://localhost:3847` and `?mini=1`) covering both Claude Code and Antigravity.

## Consequences
- Easier: One `npx skills add dedeha39/skills` command (with optional `--skill <name>`), unified `llms.txt` and SEO, shared privacy and release discipline.
- Superseded repos (`project-brain-skill`, `claude-usage-board`) are marked as consolidated and archived.
