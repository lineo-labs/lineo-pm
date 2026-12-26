---
title: MCP Tools
---

# MCP Tools

Endpoint: `http://localhost:8000/mcp` (Streamable HTTP). If `LINEO_TOKEN` is set, send `Authorization: Bearer <token>`.

For a short job the whole protocol is two calls: `start_task` (with one activity, claimed for you) and `finish_task`.

Every tool takes the caller's `agent_key` (injected by the hooks at session start, or returned by `register_agent`). Answers are plain text meant for the model, and tools that write answer with a receipt (what changed, the new ids), not with the whole item: `open_item` shows it; when the task changed or messages arrived since the agent last looked, the answer ends with a `[LINEO]` notice, followed by the hold reason if the human paused or stopped the task.

## Identity and board

| Tool | Arguments | Description |
|---|---|---|
| `register_agent` | `name?`, `kind?`, `workspace?`, `parent_agent_key?`, `agent_key?` | Join Lineo without hooks; returns the key, the rules and the project map |
| `open_item` | `agent_key`, `ref`, `conversation?` | Open an entry of the [project map](/concepts/memory#the-project-map): `t12` task, `a40` activity, `th3` thread, `b28` brainstorm, `p11` knowledge page. `conversation=true` adds the messages behind a task, activity or brainstorm |
| `describe_project` | `agent_key`, `about` | Write what the workspace is (at most 400 characters): the first line of the map |
| `list_tasks` | `agent_key`, `status?`, `workspace?`, `branch?`, `session?`, `since?`, `until?` | Tasks of the agent's workspace (`'*'` for all), newest first. `status`: `open` (default), `finished`, `all` or a comma list (`todo,done`); finished tasks show their date and summary. `branch` / `session` (`'mine'` for the agent's own) filter by label; `since` / `until` (`YYYY-MM-DD` or ISO datetime, a bare `until` date includes that day) bound the last update |
| `start_task` | `agent_key`, `title`, `description?`, `activities?: [{title, description?}]`, `claim_first?` (default true), `force?`, `brainstorm_id?`, `thread_id?` | Create a task the agent owns, with its first activities; the first one is claimed for the agent. If an open task of the workspace looks like the same work, nothing is created and the candidates are returned (`force=true` creates it anyway). `brainstorm_id` links it to the brainstorm the human names; `thread_id` puts it on a thread (the answer carries the thread's context; without it, a matching active thread is suggested) |
| `join_task` | `agent_key`, `task_id` | Work on an existing task: one the human wrote, one to resume, or a finished one to extend (it is reopened; tasks stopped by the human are refused). Takes over activities left in progress by inactive sessions and returns a handover: previous summary, notes, last results, open to-dos, last requests |
| `get_task` | `agent_key`, `task_id?` | The task with all activities, status and owners |
| `finish_task` | `agent_key`, `summary`, `force?` | Mark the task done with a summary; the agent's in-progress activity is completed with it. If other activities are still open (todo, blocked, owned by others) the task is **not** closed and the list is returned: complete or remove them, or pass `force=true` and explain in the summary |

## Activities

| Tool | Arguments | Description |
|---|---|---|
| `next_activity` | `agent_key` | First activity still to do and unclaimed |
| `claim_activity` | `agent_key`, `activity_id` | Take it and start it |
| `update_activity` | `agent_key`, `activity_id`, `status?`, `note?` | Set `todo`, `in_progress`, `blocked`, `done`, and/or leave a note |
| `complete_activity` | `agent_key`, `activity_id`, `result` | Done, with a short result; returns the next free activity |
| `add_activities` | `agent_key`, `activities`, `after_activity_id?` | Add activities in order |
| `get_activity` | `agent_key`, `activity_id` | Instructions, notes and result |
| `get_conversation` | `agent_key`, `task_id?`, `activity_id?`, `thinking?` | The human's requests and the agents' replies behind a task (yours by default, open or finished) or one activity, in time order with a heading per activity; reasoning only with `thinking=True` |
| `note_ideas` | `agent_key`, `notes?` (`[{kind, text}]`, kind = idea · decision · question · reference), `title?`, `summary?`, `resolve?` (question ids), `supersede?` (idea ids), `brainstorm_id?` | Keep and distill what comes out of a conversation outside tasks — the session's current brainstorm, or `brainstorm_id` when Lineo asks to distill one. Notes are valid at once; moves the distillation cursor. Without a current brainstorm it starts one with the latest request; `title` names or renames it |
| `open_brainstorm` | `agent_key`, `topic?` | The human typed `/brainstorm [topic]`: file the conversation from their request on under a new brainstorm. With a `topic`, also lists earlier discussions the agent may `join_brainstorm` instead. Refused on an open task |
| `list_brainstorms` | `agent_key`, `query?`, `workspace?`, `since?` | Earlier brainstorms with their first notes, newest first; `query` finds those about a topic |
| `get_brainstorm` | `agent_key`, `brainstorm_id?`, `conversation?`, `thinking?` | Notes by kind and the tasks that came out of it (current one by default); with `conversation` the requests and replies |
| `join_brainstorm` | `agent_key`, `brainstorm_id` | Continue an earlier brainstorm: its notes, and the conversation from the latest request on goes to it; a brainstorm just opened with `open_brainstorm` moves into it |
| `link_brainstorm` | `agent_key`, `brainstorm_id` (null unlinks), `task_id?` | Link a task (yours by default) to the brainstorm the human says it came out of |
| `start_thread` | `agent_key`, `title`, `goal?`, `task_ids?`, `brainstorm_id?`, `planned?: [{title, description?}]` | Open a thread (a line of work toward a goal) with existing tasks, planned ones and a brainstorm that feeds it |
| `list_threads` | `agent_key`, `query?`, `status?` (default `active,paused`; `all`), `workspace?` | Threads with their progress (done · now · planned) |
| `get_thread` | `agent_key`, `thread_id?` | Goal, where we are, the line (tasks with their results), open questions, decisions, brainstorms (your task's thread by default) |
| `update_thread` | `agent_key`, `thread_id?`, `summary?`, `goal?`, `status?`, `title?`, `notes?: [{kind: question\|decision, text}]` | Keep the thread current; write `summary` when you finish one of its tasks |
| `set_thread` | `agent_key`, `thread_id` (null takes it off), `task_id?` | Put a task (yours by default) on a thread; answers with the thread's context |
| `plan_tasks` | `agent_key`, `tasks: [{title, description?}]`, `thread_id?` | Planned tasks (to do, nobody on them) at the end of the line |
| `search_pages` | `agent_key`, `query?`, `workspace?` | Knowledge pages (what the project knows, by topic) about a topic, or all |
| `get_page` | `agent_key`, `page_id` | A page: what it is, how it works, decisions, pitfalls, code, open questions — with item ids and sources |
| `update_page` | `agent_key`, `page_id?` (none + `title` starts a page), `title?`, `what?`, `how?`, `add?: [{kind: decision\|pitfall\|code\|question, text}]`, `resolve?`, `remove?`, `change?`, `brainstorm_id?` | Change only what changed; items are sourced to your task. Lineo asks for it in `finish_task` |
| `export_pages` | `agent_key`, `page_id?`, `workspace?` | Pages as Markdown, each with its file name `docs/knowledge/<slug>.md` |
| `remove_activity` | `agent_key`, `activity_id`, `reason` | Remove an activity that is no longer needed; the reason is logged for the human |

## Waiting, memory, coordination

| Tool | Arguments | Description |
|---|---|---|
| `wait_for_human` | `agent_key` | Wait while the task is paused. Returns *you can continue*, that the task was stopped, or *still waiting* after ~4 minutes — then call again |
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
finish_task("login fixed, tests added")
```
