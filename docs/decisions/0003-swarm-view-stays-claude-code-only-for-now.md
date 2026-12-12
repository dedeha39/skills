# 0003: swarm-view stays Claude Code-only for now

- **Date:** 2026-12-12
- **Status:** Accepted

## Context
The owner asked whether swarm-view works with Codex CLI and Antigravity, and whether the other skills are universal. swarm-view reads Claude Code's layout: a coordinator transcript plus `subagents/agent-<id>.jsonl` and `.meta.json`, linked by tool-use ids.

## What was checked (structure only, no content copied)
- **Codex CLI:** `~/.codex` on the test machine held only installed skills, with no `sessions/` logs. The rollout events `usage-report` parses (`session_meta`, `turn_context`, token counts) have no parent/child session link or agent-message event.
- **Antigravity:** `brain/<conversation-id>/.system_generated/logs/transcript.jsonl` has steps with source, type, status, model, tokens and tool_calls. `messages/<id>.json` has sender, recipient, title, content, the originating tool (`invoke_subagent`, `send_message`, `swarm`) and `rootConversationId`. The swarm sidecar events have `parentConversationId`, `nestingDepth` and `subagentSpec`. The conversation stores are SQLite or protobuf.

## Options considered
1. Build a Codex adapter from the format we assume.
2. Build an Antigravity adapter from the JSON files now.
3. Document Claude Code-only support, with what each agent is missing, and keep the evidence for a later adapter.

## Decision
Option 3. Codex has no verifiable subagent structure. Antigravity's JSON files look sufficient, but only one machine's sample was available, Antigravity already ships its own Swarm view, and a guessed adapter would show wrong data. The compatibility table in the README shows per-skill support; the other three skills work in all three agents.

## Consequences
- Users get an honest answer in the README and SKILL.md.
- An Antigravity adapter is the next step if there is demand. It would use the JSON files above, not the SQLite or protobuf stores (zero dependencies, Node 18).
