# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Ground rules

- **Zero runtime dependencies.** Scripts run on a stock Node.js 18+ install. No `package.json` dependencies, no CDNs, no build step.
- **Local only.** Nothing may send data off the machine. Live servers bind `127.0.0.1` by default and keep the Host-header guard.
- **Never commit real data.** No personal names, OS usernames, absolute home paths, session logs, tokens or secrets. Screenshots come from `--demo` mode only.
- **Self-contained skills.** Everything a skill needs lives inside `skills/<name>/` (`SKILL.md`, `scripts/`, `references/`, `assets/`). Reference files from `SKILL.md` with relative paths or `${CLAUDE_SKILL_DIR}`.

## Before you open a PR

```bash
git config core.hooksPath .githooks     # optional: run the privacy check on every commit
node scripts/validate-skills.mjs        # SKILL.md frontmatter + marketplace.json
node scripts/check-private.js           # privacy guard (add local terms to .private-terms.local)
node --test tests/*.test.mjs            # unit + demo smoke tests
```

Optionally validate with the reference tool from [agentskills.io](https://agentskills.io/specification): `skills-ref validate skills/<name>`, and with Claude Code: `claude plugin validate .`.

## Adding a skill

1. Create `skills/<name>/SKILL.md` with `name` (same as the folder), `description` (trigger phrases first, max 1024 chars), `license`, `compatibility` and `metadata.version`. Keep the body short (under 500 lines) and move detail to `references/`.
2. Add a plugin entry to `.claude-plugin/marketplace.json`.
3. Add a row to the skill table in `README.md`, a line in `llms.txt` and an entry in `CHANGELOG.md`.
4. Add tests under `tests/` (use synthetic data).

## Updating prices

Edit `skills/usage-report/scripts/prices.json`: change the rates, set the model's `source` and `lastVerified`, update the top-level `lastVerified`, and run the tests. Only use official provider pricing pages as sources.

## Commits

Small, focused commits with a clear message. Never use `--no-verify`.
