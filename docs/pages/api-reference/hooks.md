---
title: Hooks & Setup
---

# Hooks & Setup

## Hook endpoint

`POST /api/agent-hooks/{client}/{event}` — `client` is `claude` or `opencode`; the body is the client's hook JSON (`hook_event_name` in the body wins over `{event}`). Requires `LINEO_TOKEN` if set.

### Fields Lineo reads

| Field | Meaning |
|---|---|
| `session_id` | Agent identity (master) |
| `agent_id`, `agent_type` | Subagent identity and name (Claude Code) |
| `parent_session_id`, `agent_name` | Subagent parent and name (opencode) |
| `workspace` | Repository name (sent by the hook script); otherwise derived from `cwd` |
| `branch` | Current git branch (hook script / plugin); stored on the agent and added as a label to its task |
| `model` | Model the agent runs on (from the hook input or the transcript); added as a label |
| `source` | `SessionStart` source; `compact`, `resume`, `clear` add the agent's status |
| `prompt` | `UserPromptSubmit`: the human's request, recorded on the task |
| `tool_name`, `tool_input` | Tool call (`TodoWrite` / `todowrite` input is stored as the to-do list; the first file edit without a task triggers a reminder) |
| `stop_hook_active` | `Stop`: the agent was already asked to continue once. An agent with a blocked activity, or that messaged the human after the last request, is never held |
| `transcript` | `[{kind: "thinking" \| "text", text, ts?, uuid?}]` — reasoning and text; with `ts` (ISO, when it was written) it is filed under the activity in progress at that time, otherwise under the current one; `uuid` is the transcript message id: with it, a block sent again is stored once |
| `usage` | `[{id, model?, ts?, input, output, cache_read, cache_write, reasoning}]` — tokens of each agent reply (one per message `id`: repeats replace, never add), filed under the task / activity of `ts` |

### Answers

| Event | Answer |
|---|---|
| `SessionStart`, `SubagentStart`, `UserPromptSubmit`, `PostToolUse` | `{"hookSpecificOutput": {"hookEventName", "additionalContext"}}` for Claude Code, `{"context"}` for other clients, or `{}` |
| `PreToolUse` | `{"hookSpecificOutput": {"permissionDecision": "deny", "permissionDecisionReason"}}` (Claude Code) or `{"decision": "block", "reason"}` while the agent is held; otherwise `{}` |
| `Stop`, `SubagentStop`, `idle` | `{"decision": "block", "reason"}` to keep the agent going, or `{}` |
| `SessionEnd`, other events | `{}` |

## Setup

| Method | Path | Description |
|---|---|---|
| `GET` | `/setup` | Markdown instructions any agent follows to connect its repository: it identifies itself and follows its section (`?client=claude\|opencode\|other` narrows the page) |
| `GET` | `/setup/claude/lineo-hook.mjs` | The Claude Code hook script |
| `GET` | `/setup/opencode/lineo.js` | The opencode plugin |
| `GET` | `/setup/commands/{name}.md` | A command the human can type: `brainstorm` or `lineo-init` |
| `GET` | `/health` | `{"status": "ok"}` |
