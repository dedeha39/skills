# 0004: agentic-calis gates merges with a script, and may push

- **Date:** 2026-12-25
- **Status:** Accepted

## Context
The owner wants several agents on one project without them touching each other's files, merges on the local machine before GitHub, and always a working version to return to. The roster should be discussed and tried on 1-2 tasks before a project moves to GitHub.

## Options considered
1. Instructions only, in `SKILL.md`.
2. A bash script.
3. A Node script with a JSON config in the project.

## Decision
Option 3. Section limits, the test before each merge and the version tags are checked by `agentic.mjs`, not left to an agent's memory. Node matches the rest of this repo and runs the same on Windows, macOS and Linux.

This is the first skill that uses the network by itself: `git push` to the project's own `origin`. It needs `"push": true` in `.agentic/config.json`, which is off by default, because a project may already have an `origin` while its roster is still on trial.

## Consequences
- A "working version" is only as good as the project's test command.
- Rollback adds a commit and never force-pushes. It keeps the current roster and push setting, so going back doesn't silently drop an agent or stop pushes.
- Commits made directly on the main branch bypass the check. The skill tells the coordinator to use its own section instead.
