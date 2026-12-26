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
| `open_item` | `agent_key`, `ref?`, `conversation?`, `thinking?` | Open anything by its reference: `t12` task, `a40` activity, `th3` thread, `b28` brainstorm, `p11` knowledge page (see the [project map](/concepts/memory#the-project-map)). Without `ref` your task, or your current brainstorm; `t`, `th` or `b` alone is your current one. `conversation=true` adds the requests and replies behind a task, activity or brainstorm, `thinking=true` the reasoning too |
| `describe_project` | `agent_key`, `about` | Write what the workspace is (at most 400 characters): the first line of the map |
| `search` | `agent_key`, `query?`, `kind?`, `status?`, `workspace?`, `branch?`, `session?`, `since?`, `until?` | Find tasks, threads, brainstorms and pages about `query`, or list them. `kind`: `all` (default), `tasks`, `threads`, `brainstorms`, `pages`. `status`: for tasks `open`, `finished`, `all` or a comma list (`todo,done`); for threads `all` or a comma list (`active,paused`); by default what is open, or any status with a `query`. `workspace='*'` for all. `since` / `until` (`YYYY-MM-DD` or ISO datetime, a bare `until` date includes that day) bound the last update. `branch` / `session` (`'mine'` for the agent's own) filter tasks |
| `start_task` | `agent_key`, `title`, `description?`, `activities?: [{title, description?}]`, `claim_first?` (default true), `force?`, `brainstorm_id?`, `thread_id?` | Create a task the agent owns, with its first activities; the first one is claimed for the agent. If an open task of the workspace looks like the same work, nothing is created and the candidates are returned (`force=true` creates it anyway). `brainstorm_id` links it to the brainstorm the human names; `thread_id` puts it on a thread (the answer carries the thread's context; without it, a matching active thread is suggested) |
| `join_task` | `agent_key`, `task_id` | Work on an existing task: one the human wrote, one to resume, or a finished one to extend (it is reopened; tasks stopped by the human are refused). Takes over activities left in progress by inactive sessions and returns a handover: previous summary, notes, last results, open to-dos, last requests |
| `update_task` | `agent_key`, `task_id?`, `thread_id?`, `brainstorm_id?` | Link a task (yours by default) to a thread (answers with its context) or to the brainstorm it came out of; `0` takes the link off |
| `finish_task` | `agent_key`, `summary`, `force?` | Mark the task done with a summary; the agent's in-progress activity is completed with it. If other activities are still open (todo, blocked, owned by others) the task is **not** closed and the list is returned: complete or remove them, or pass `force=true` and explain in the summary |

## Activities

| Tool | Arguments | Description |
|---|---|---|
| `claim_activity` | `agent_key`, `activity_id?` | Take it and start it; without an id, the first one still to do and unclaimed |
| `update_activity` | `agent_key`, `activity_id`, `status?`, `note?` | Set `todo`, `in_progress`, `blocked`, `done`, and/or leave a note. `removed` takes the activity off the task: the `note` says why and is logged for the human |
| `complete_activity` | `agent_key`, `activity_id`, `result`, `claim_next?` (default true) | Done, with a short result; the next free activity is claimed for the agent. `claim_next=false` when it stops there or the next must wait. Subagents and paused tasks only get to see it |
| `add_activities` | `agent_key`, `activities`, `after_activity_id?` | Add activities in order |
| `note_ideas` | `agent_key`, `notes?` (`[{kind, text}]`, kind = idea · decision · question · reference), `title?`, `summary?`, `resolve?` (question ids), `supersede?` (idea ids), `brainstorm_id?` | Keep and distill what comes out of a conversation outside tasks — the session's current brainstorm, or `brainstorm_id` when Lineo asks to distill one. Notes are valid at once; moves the distillation cursor. Without a current brainstorm it starts one with the latest request; `title` names or renames it |
| `open_brainstorm` | `agent_key`, `topic?`, `brainstorm_id?` | The human typed `/brainstorm [topic]`: file the conversation from their request on under a new brainstorm. With a `topic`, also lists earlier discussions the agent may resume instead: with `brainstorm_id` it gets that brainstorm's notes and the conversation from the latest request on goes there (a brainstorm just opened moves into it). Refused on an open task |
| `start_thread` | `agent_key`, `title`, `goal?`, `task_ids?`, `brainstorm_id?`, `planned?: [{title, description?}]` | Open a thread (a line of work toward a goal) with existing tasks, planned ones and a brainstorm that feeds it |
| `update_thread` | `agent_key`, `thread_id?`, `summary?`, `missing?`, `goal?`, `status?`, `title?`, `notes?: [{kind: question\|decision, text}]`, `planned?: [{title, description?}]` | Keep the thread current; write `summary` (what was done and decided) and `missing` (what is left, most important first: the map shows it) when you finish one of its tasks. `planned` adds tasks to do, nobody on them, at the end of the line |
| `update_page` | `agent_key`, `page_id?` (none + `title` starts a page), `title?`, `what?`, `how?`, `add?: [{kind: decision\|pitfall\|code\|question, text}]`, `resolve?`, `remove?`, `change?`, `brainstorm_id?`, `outdated?` (sets the page aside, `false` brings it back) | Change only what changed; items are sourced to your task. Lineo asks for it in `finish_task` |

## Waiting, memory, coordination

| Tool | Arguments | Description |
|---|---|---|
| `wait_for_human` | `agent_key` | Wait while the task is paused. Returns *you can continue*, that the task was stopped, or *still waiting* after ~4 minutes — then call again |
| `log_progress` | `agent_key`, `note`, `activity_id?` | Progress note on the current activity |
| `my_status` | `agent_key` | Task, current activity with notes, holds, completed work, to-do list, the other agents on the task with their keys, unread messages and task changes |
| `send_message` | `agent_key`, `body`, `to_agent_key?`, `activity_id?` | Message the human and the agents on the task, or one agent |

## Typical flow

```
start_task("Fix login", activities=[reproduce, fix, test])   # #1 is claimed for you
work → log_progress → complete_activity(#1, "repro in test_auth.py")
work on #2, claimed for you → … [LINEO] notice: the human added #4 → follow it
finish_task("login fixed, tests added")
```
