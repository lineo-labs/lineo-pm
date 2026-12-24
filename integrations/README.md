# Connecting agents to Lineo

Lineo talks to agents through two channels:

- **MCP** (`http://localhost:8000/mcp`, Streamable HTTP): the tools agents call to start or join tasks, claim and complete activities, add activities, wait for the human and message each other.
- **Hooks** (`POST /api/agent-hooks/{client}/{event}`): lifecycle events sent automatically by the client. Lineo uses them to register sessions and subagents, log tool calls, store reasoning and text from the transcript, and answer with context that injects task changes and human messages into the running agent — or blocks it when the human paused or stopped its task.

No configuration per repository: every session shows up on the board, in the workspace of its git root. At session start the agent sees the open tasks of its workspace and either joins one or starts a new one. Subagents join their master's task automatically.

If `LINEO_TOKEN` is set on the server, set the same variable for the agents: it is sent as `Authorization: Bearer …` on both channels.

## Self-service setup

Tell any agent the same message: *"Connect this repository to Lineo: read http://localhost:8000/setup and follow the instructions."*. `/setup` is one page for every client: the agent identifies itself (and its version) and follows its section — Claude Code (hook script, MCP server, hooks), opencode (plugin, MCP server) or any other MCP client (MCP server, `register_agent`). Then it asks you to restart the session. `?client=claude|opencode|other` narrows the page to one section. The same hooks can go in `~/.claude/settings.json` to connect every repository at once.

## Claude Code

`claude-code/` is a Claude Code plugin: `hooks/hooks.json`, `scripts/lineo-hook.mjs` (needs only Node, which Claude Code already has), `.mcp.json` and the `/brainstorm [topic]` command (`commands/brainstorm.md`), which keeps the conversation as a brainstorm.

The hook script forwards each event, adds the workspace (git root of the session) and, on `PostToolUse` / `Stop` / `SubagentStop`, the new reasoning and text blocks of the session transcript (read incrementally; a subagent's transcript is read when it stops). Depending on the model, reasoning in the transcript may be summarized or not readable.

```bash
claude --plugin-dir /path/to/lineo-pm/integrations/claude-code
```

Set `LINEO_URL` if Lineo isn't on `http://localhost:8000`.

| Hook | What Lineo does |
|---|---|
| `SessionStart` | registers the master agent, injects the protocol, its `agent_key` and the open tasks of its workspace (or its own task); after a compaction / resume also its status (current activity, notes, to-do list) |
| `UserPromptSubmit` | records the request (on the task, or on the brainstorm opened with `/brainstorm`); injects task changes and messages, and asks to distill a brainstorm left idle |
| `SubagentStart` / `SubagentStop` | registers the subagent under its master (key `<session>:<agent_id>`) on the master's task, injects its own key and the task / stores its reasoning and marks it done; a subagent that still owns an in-progress activity is asked to complete it first |
| `PreToolUse` | while the task is paused or stopped, or the agent waits at a checkpoint, denies every tool except Lineo's |
| `PostToolUse` | logs the tool call, stores the `TodoWrite` list and the transcript blocks; if the task changed or messages arrived, injects a `[LINEO]` notice with the diff and the updated task |
| `Stop` | for an agent working on a task: blocks the stop once if there are open activities or unread human messages; always blocks while the task is paused or a checkpoint is pending; lets it go (and frees it) when the human stopped the task |
| `SessionEnd` | marks the agent done |

If Lineo is down the hook prints nothing and exits 0: the agent is never blocked.

## opencode

See [opencode/README.md](opencode/README.md).

## Other MCP clients

Add the MCP server, then ask the agent to call `register_agent(name=…, workspace=…)`, pass the returned `agent_key` to every tool, and `start_task` or `join_task`. Without hooks Lineo can't log tool calls, read reasoning or block the agent, but every Lineo tool answer still carries the `[LINEO]` notice (and the pause / stop instructions) when the task changed.

## Checkpoints

Flag an activity with ⚑ in the UI. When an agent calls `claim_activity` on it, the activity is not assigned: Lineo answers "call `wait_for_human`", shows you an approval request, and the `PreToolUse` hook blocks any other tool. `wait_for_human` waits up to 4 minutes per call and is called again until you decide:

- **Approve**: the activity is assigned to the waiting agent and started.
- **Reject** (optional note): the activity stays todo; the agent gets the note and re-reads the task.
- Removing the flag lifts the hold.

## Pause and stop

- **Pause** a task: its agents are blocked by `PreToolUse` and wait with `wait_for_human` until you **resume**.
- **Stop** a task: its agents are told to stop, summarize and end their turn; `Stop` lets them go and frees them for new work.
