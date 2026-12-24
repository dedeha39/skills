# Security policy

## Supported versions

The latest release on `main` gets fixes.

## Reporting a vulnerability

Please report security issues privately through GitHub: **Security > Report a vulnerability** on this repository (private vulnerability reporting). Do not open a public issue for anything that could expose users' data. You should get a reply within a week.

Please include the affected skill and script, steps to reproduce, and the impact.

## Threat model in short

- `usage-report` and `swarm-view` start local HTTP servers that can show usage numbers, project names, Markdown docs (usage-report) or full transcripts (swarm-view). They bind `127.0.0.1` by default and reject requests whose `Host` header is not a loopback name, which blocks DNS-rebinding attacks from web pages. Binding another address is an explicit opt-in that prints a warning.
- The scripts load no remote assets and make no outbound network requests, with one opt-in exception: after the user clicks "Show remaining limits", `usage-report` reads the Claude Code and Codex logins stored on the machine and sends them only to `api.anthropic.com` and `chatgpt.com`. It is off by default, and the logins are never logged, stored or refreshed.
- `usage-report` reads only token counts, model ids, timestamps and folder names from logs; it never stores prompt or reply text.
- The privacy pre-commit hook (`project-brain`) scans for OS user paths and private terms; it is a safety net, not a guarantee.
