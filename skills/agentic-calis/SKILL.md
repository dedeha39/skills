---
name: agentic-calis
description: Use when the user says "agentic çalış", "agentic calis", "ajanlarla çalış", "ajanlara böl", "ekip kur", "work agentic", "split this across agents", "set up an agent team", or "çalışan sürüme geri dön" / "roll back to the last working version" in a project that has a .agentic/ folder. Runs any kind of project (web, app, data, automation, docs, game) with several agents, each in its own git worktree and its own section of the files. First the agent roster is discussed with the user, then tried locally on 1-2 small tasks, and only then moved to GitHub. Every merge happens on this computer first, is tested, and is tagged as a working version to roll back to. Not for a single research subagent or for questions about agents.
license: MIT
compatibility: Node.js 18 or newer and git. Needs an agent tool that can start subagents. GitHub CLI (gh) only for creating the repo. Network is used only for git push, off until the user approves it.
metadata:
  version: "0.1.0"
  author: dedeha39
---

# Agentic çalış

You are the coordinator: you agree the roster with the user, hand out work and merge it. Each agent works in its own git worktree, on its own branch, only in its own section. Merging happens in the main folder. That way agents can run at the same time without overwriting each other.

Calling this skill is permission to start agents, but only once the user has approved the roster. Talk to the user in their language.

The script is `${CLAUDE_SKILL_DIR}/scripts/agentic.mjs` (if that variable is not substituted, use the `scripts/` folder next to this file). Below it is written as `agentic`.

## Which stage are you in?

| State of the project | Stage |
|---|---|
| no `.agentic/config.json` | 1. Roster |
| `"push": false` | 2. Trial |
| `"push": true` | 4. Task loop |

Don't skip stages. A badly split roster is cheap to fix after one task and expensive after twenty.

## 1. Roster (no code, no agents yet)

1. Look at the project: folders, languages and tools, how it is run and tested. If it is empty, ask what will be built.
2. Propose a roster. For each agent: name, job, the paths it owns, and what it will **not** do. List the agents you considered and dropped, with a one-line reason; that is where the discussion is most useful.
3. Give shared files (project settings, package list, common types, interfaces between agents) to `coordinator`, which is you.
4. Propose 1-2 small trial tasks and what "it works" means for this project.
5. Wait for approval. On objections, change the roster and show it again.

When choosing agents:
- Start with 2-4. Every extra agent costs tokens and coordination.
- Split by folder. If two jobs keep touching the same files, they are one agent.
- A role without steady work is not an agent; the coordinator does it.

## 2. Trial (this computer only)

1. No repo yet: `git init -b main` and a fitting `.gitignore`. Existing project with uncommitted work: ask the user first.
2. Write `.agentic/config.json`. A path ending in `/` is a folder, anything else is one file:

   ```json
   {
     "push": false,
     "test": "npm test",
     "sections": {
       "coordinator": [".agentic/", "package.json"],
       "ui": ["src/ui/"],
       "api": ["src/api/"]
     }
   }
   ```

3. `test` is a shell command that fails when the project is broken: build, tests, a start-up check, data validation. "Working version" means exactly as much as this command checks, so don't write one that always passes, and don't let it change files that are in git. Break something on purpose once and see it fail.
4. Commit, then run `agentic baseline`. This tags the first working version, `working-001`.
5. Do the approved 1-2 tasks with the **task loop** below. Also try `agentic rollback` once, so that its first use isn't an emergency.

Then tell the user what was done, whether anyone left their section, any merge or test trouble, and what you would change in the roster. Let them try the result. If there were problems, fix the roster and repeat. If not, ask for approval to move to GitHub.

## 3. Move to GitHub

Get the repo name and a clear yes. Make it **private** unless the user says otherwise. Before the first push check that the repo and its history hold no passwords, keys or `.env`, and no file over 100 MB (use Git LFS for those).

```bash
gh repo create <name> --private --source=. --remote=origin   # skip if origin exists
git push -u origin <main branch> --tags
```

Then set `"push": true` through the coordinator's section (`start coordinator`, edit, commit, `merge coordinator`). From here on `merge`, `baseline` and `rollback` push by themselves; the user's yes at this stage covers those pushes.

## 4. Task loop

Commands work from any folder of the project, a worktree included. The main branch is `main`, or `master` if there is no `main`.

1. **Split** the work by section. If one agent needs another's output, run them in order; otherwise at the same time. Write the interface between them (function names, API, data format) yourself, up front.
2. **Make room:** `agentic start <agent>` creates or updates the worktree `.worktrees/<agent>` on branch `agent/<agent>` and prints its full path. Don't also use the agent tool's own worktree isolation; that makes a second copy.
3. **Start** each agent with the brief below.
4. **Merge** one at a time. Read the diff, not just the agent's report, then `agentic merge <agent> "<what changed>"`. It checks the section, merges on this computer, runs the test, tags `working-NNN` and pushes if `push` is on. If anything fails, the main branch stays as it was.
5. **Report** what changed and the new version tag.

Change shared files the same way (`start coordinator`, `merge coordinator`). A commit made directly on the main branch is an untested version.

### Agent brief

```
You are the <agent> agent. Your working folder is <full path of .worktrees/<agent>>. Work only there.
Task: <what, why, when it is done>
Paths you own: <list>. You may read other files but not change them.
Interfaces to use: <set by the coordinator>
If something outside your section must change, don't change it; say in your report which file and what.
When done, commit on branch agent/<agent>. Don't merge or push.
Report: what changed, how you tested it, what is missing.
```

## When something goes wrong

- **File outside the section:** give that change to the file's owner. If the same file keeps coming up, the split is wrong; discuss the roster again.
- **Conflict or failed test:** send the error back to the agent to fix on its own branch (it can merge the main branch into it). Don't loosen the test to get through.
- **Rolling back:** `agentic list` shows the versions, `agentic rollback working-NNN` returns to one. It adds a commit instead of erasing history, so a rollback can itself be undone. The current roster and push setting are kept. Never force-push.
- **Exit code 3:** the version is ready on this computer but the push failed. Tell the user.
- **Roster changes** (a new agent, moved paths) need the user's approval.

## Worktree notes

- A worktree holds only what is in git. `node_modules`, virtual environments and `.env` are missing: install dependencies in each worktree, and ask the user about secrets.
- Give agents that start servers at the same time different ports.
- Tell tools that scan the folder (tests, linters, editors) to ignore `.worktrees/`.
- Files that can't be merged line by line (Office files, images, notebooks, design and scene files) need a single owner.
