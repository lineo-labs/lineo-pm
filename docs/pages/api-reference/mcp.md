---
title: MCP Tools
---

# MCP Tools

Endpoint: `http://localhost:8000/mcp` (Streamable HTTP). If `LINEO_TOKEN` is set, send `Authorization: Bearer <token>`.

For a short job the whole protocol is two calls: `start_task` (with one activity, claimed for you) and `finish_task`.

Every tool takes the caller's `agent_key` (injected by the hooks at session start, or returned by `register_agent`). Answers are plain text meant for the model; when the task changed or messages arrived since the agent last looked, the answer ends with a `[LINEO]` notice, followed by the hold reason if the human paused or stopped the task.

## Identity and board

| Tool | Arguments | Description |
|---|---|---|
| `register_agent` | `name?`, `kind?`, `workspace?`, `parent_agent_key?`, `agent_key?` | Join Lineo without hooks; returns the key and the board |
| `list_tasks` | `agent_key`, `status?`, `workspace?`, `branch?`, `session?`, `since?`, `until?` | Tasks of the agent's workspace (`'*'` for all), newest first. `status`: `open` (default), `finished`, `all` or a comma list (`todo,done`); finished tasks show their date and summary. `branch` / `session` (`'mine'` for the agent's own) filter by label; `since` / `until` (`YYYY-MM-DD` or ISO datetime, a bare `until` date includes that day) bound the last update |
| `start_task` | `agent_key`, `title`, `description?`, `activities?: [{title, description?}]`, `claim_first?` (default true), `force?`, `brainstorm_id?` | Create a task the agent owns, with its first activities; the first one is claimed for the agent. If an open task of the workspace looks like the same work, nothing is created and the candidates are returned (`force=true` creates it anyway). `brainstorm_id` links it to the brainstorm the human names |
| `join_task` | `agent_key`, `task_id` | Work on an existing task: one the human wrote, one to resume, or a finished one to extend (it is reopened; tasks stopped by the human are refused). Takes over activities left in progress by inactive sessions and returns a handover: previous summary, notes, last results, open to-dos, last requests |
| `get_task` | `agent_key`, `task_id?` | The task with all activities, status and owners |
| `finish_task` | `agent_key`, `summary`, `force?` | Mark the task done with a summary; the agent's in-progress activity is completed with it. If other activities are still open (todo, blocked, waiting for approval, owned by others) the task is **not** closed and the list is returned: complete or remove them, or pass `force=true` and explain in the summary |

## Activities

| Tool | Arguments | Description |
|---|---|---|
| `next_activity` | `agent_key` | First activity still to do and unclaimed |
| `claim_activity` | `agent_key`, `activity_id` | Take it and start it; on a checkpoint, puts it on hold instead |
| `update_activity` | `agent_key`, `activity_id`, `status?`, `note?` | Set `todo`, `in_progress`, `blocked`, `done`, and/or leave a note |
| `complete_activity` | `agent_key`, `activity_id`, `result` | Done, with a short result; returns the next free activity |
| `add_activities` | `agent_key`, `activities`, `after_activity_id?` | Add activities in order |
| `get_activity` | `agent_key`, `activity_id` | Instructions, notes and result |
| `get_conversation` | `agent_key`, `task_id?`, `activity_id?`, `thinking?` | The human's requests and the agents' replies behind a task (yours by default, open or finished) or one activity, in time order with a heading per activity; reasoning only with `thinking=True` |
| `note_ideas` | `agent_key`, `notes?` (`[{kind, text}]`, kind = idea · decision · question · reference), `title?` | Keep what comes out of a conversation outside tasks in the session's brainstorm (started if needed); `title` names it. Refused while on an open task (use `log_progress`) |
| `list_brainstorms` | `agent_key`, `query?`, `workspace?`, `since?` | Earlier brainstorms with their first notes, newest first; `query` finds those about a topic |
| `get_brainstorm` | `agent_key`, `brainstorm_id?`, `conversation?`, `thinking?` | Notes by kind and the tasks that came out of it (current one by default); with `conversation` the requests and replies |
| `join_brainstorm` | `agent_key`, `brainstorm_id` | Continue an earlier brainstorm: its notes, and the conversation from now on goes to it |
| `link_brainstorm` | `agent_key`, `brainstorm_id` (null unlinks), `task_id?` | Link a task (yours by default) to the brainstorm the human says it came out of |
| `remove_activity` | `agent_key`, `activity_id`, `reason` | Remove an activity that is no longer needed; the reason is logged for the human |

## Waiting, memory, coordination

| Tool | Arguments | Description |
|---|---|---|
| `wait_for_human` | `agent_key`, `activity_id?` | Wait while the task is paused or a checkpoint is pending (pass the activity). Returns *approved*, *rejected* (with the note), *you can continue*, or *still waiting* after ~4 minutes — then call again |
| `log_progress` | `agent_key`, `note`, `activity_id?` | Progress note on the current activity |
| `my_status` | `agent_key` | Task, current activity with notes, holds, completed work, to-do list |
| `send_message` | `agent_key`, `body`, `to_agent_key?`, `activity_id?` | Message the human and the agents on the task, or one agent |
| `read_messages` | `agent_key` | Unread messages and task changes |
| `list_agents` | `agent_key` | Agents on the task with keys and current activity |
| `get_changes` | `agent_key`, `since_version` | Activity changes after a version |

## Typical flow

```
start_task("Fix login", activities=[reproduce, fix, test])   # #1 is claimed for you
work → log_progress → complete_activity(#1, "repro in test_auth.py")
claim_activity(#2) → … [LINEO] notice: the human added #4 → follow it
claim_activity(#3) → CHECKPOINT → wait_for_human(#3) → APPROVED → work → complete_activity
finish_task("login fixed, tests added")
```
