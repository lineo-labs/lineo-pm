---
title: REST API
---

# REST API

All endpoints are under `/api`. Interactive docs (OpenAPI) are at `http://localhost:8000/docs`. Timestamps are UTC without a timezone suffix.

## Board

| Method | Path | Description |
|---|---|---|
| `GET` | `/tasks?workspace=&status=&label=` | The board: tasks with `activities_total`, `activities_done`, `current_activity`, `agent_ids`, `labels`, `elapsed_seconds`, `work_seconds`, `agent_seconds`. `status` accepts a comma separated list; `label=branch:main` is repeatable (AND across keys, OR among values of one key). |
| `GET` | `/labels/{key}?workspace=` | Values of a label (e.g. `branch`) with their number of tasks |
| `POST` | `/tasks` | Create a task as the human: `{title, description?, workspace?, activities?: [{title, description?}]}` |
| `GET` | `/map?workspace=` | The project map as agents get it at session start, as text |
| `GET` | `/project?workspace=` | The workspace's description (`about`, who wrote it and when) and its `map` with `map_tokens` |
| `PUT` | `/project` | `{workspace, about}` — write the description (at most 400 characters) |
| `GET` | `/workspaces` | Known workspaces |
| `GET` | `/agents` | All agents |
| `GET` | `/events?after_id=&limit=` | Global activity feed, newest first (or the events after `after_id`) |
| `GET` | `/stream?after_id=` | Board SSE stream |

## Task

| Method | Path | Description |
|---|---|---|
| `GET` | `/tasks/{id}` | Task |
| `GET` | `/tasks/{id}/text` | The task rendered as the text agents read |
| `GET` | `/tasks/{id}/timing` | `elapsed_seconds`, `work_seconds`, `agent_seconds`, `per_agent`, `per_activity` |
| `PUT` | `/tasks/{id}` | Edit `title`, `description`, `workspace` (agents are notified) |
| `DELETE` | `/tasks/{id}` | Delete the task and its history |
| `POST` | `/tasks/{id}/pause` · `/resume` · `/cancel` · `/reopen` | Pause, resume, stop, reopen |
| `GET` | `/tasks/{id}/similar` | Open tasks of the same workspace that look like the same work |
| `POST` | `/tasks/{id}/merge` | `{into_task_id}` — merge this task into another and delete it |
| `GET` | `/tasks/{id}/agents` | Agents on the task or that worked on it |
| `GET` | `/tasks/{id}/events?after_id=&limit=&activity_id=` | Task feed; `activity_id` narrows it to one activity (reasoning, text, tools, notes) |
| `GET` | `/tasks/{id}/sessions` | The client sessions that worked on the task: the one that started it (`started_it`), then those that resumed it — client, first/last time, messages |
| `GET` | `/tasks/{id}/usage` | Tokens of the task: `total`, `outside_activities`, `per_activity`, `per_agent`, `per_model` and Lineo's share by tool or kind (`lineo`); board cards carry `tokens` |
| `GET` | `/tasks/{id}/conversation?activity_id=&thinking=` | The session conversation behind the task: requests (`prompt`) and replies (`said`, `thinking` if asked), oldest first |
| `GET` | `/tasks/{id}/conversation.md?activity_id=&thinking=` | The same as readable text |
| `GET` | `/brainstorms?workspace=&q=&since=&include_untitled=` | Brainstorms with notes, message count, `tokens` and the tasks that came out of them, newest first |
| `GET` | `/brainstorms/{id}` | One brainstorm, with the `sessions` that started and continued it |
| `PATCH` | `/brainstorms/{id}` | Rename (`title`), archive (`status`: `open` / `archived`) or edit `summary` |
| `PUT` | `/tasks/{id}` with `brainstorm_id` / `thread_id` | Link the task to a brainstorm / put it on a thread (`null` unlinks) |
| `DELETE` | `/brainstorms/{id}` | Delete it with notes and conversation (its tasks stay) |
| `POST` | `/brainstorms/cleanup?workspace=` | Delete the brainstorms nothing came out of: untitled, no notes, no task, feeding no thread, idle for 10 minutes; returns `{deleted: [ids]}` |
| `POST` | `/brainstorms/{id}/notes` | Add a note `{kind, text}` as the human |
| `PATCH`/`DELETE` | `/brainstorms/{id}/notes/{note_id}` | Edit a note, `resolved` (questions) / `superseded` (ideas), or delete it |
| `GET` | `/brainstorms/{id}/conversation?thinking=` | Its requests and replies, oldest first |
| `GET` | `/brainstorms/{id}/conversation.md?thinking=` | Notes, tasks and conversation as text |
| `GET` | `/threads?workspace=&status=&q=` | Threads with their stops (task id, title, status), brainstorms and open questions counts, and `tokens` (sum of their tasks) |
| `POST` | `/threads` | Create `{title, goal?, workspace?, task_ids?, brainstorm_id?}` |
| `GET` | `/threads/{id}` | Detail: tasks as board cards (in line order), notes, `fed_by` brainstorms and their questions/decisions (`fed_notes`) |
| `GET` | `/threads/{id}/text` | The thread as agents see it |
| `GET` | `/threads/{id}/pages` | The knowledge pages its tasks created or updated |
| `PATCH` | `/threads/{id}` | `title`, `goal`, `status` (active · paused · done · dropped), `summary`, `missing` |
| `DELETE` | `/threads/{id}` | Delete (its tasks stay on the board) |
| `POST` | `/threads/{id}/tasks` | `{task_id}` puts an existing task on the line, `{title, description?}` plans a new one |
| `DELETE` | `/threads/{id}/tasks/{task_id}` | Take a task off the line |
| `POST` | `/threads/{id}/reorder` | `{ordered_task_ids}` |
| `POST`/`DELETE` | `/threads/{id}/brainstorms/{brainstorm_id}` | Link / unlink a brainstorm that feeds it |
| `POST` | `/threads/{id}/notes` · `PATCH`/`DELETE` `/threads/{id}/notes/{note_id}` | Open questions and decisions (`resolved` marks a question answered) |
| `POST` | `/brainstorms/{id}/thread` | Turn a brainstorm into a thread `{title?, goal?, idea_ids}` |
| `GET` | `/brainstorms/{id}/threads` | The threads a brainstorm feeds |
| `GET` | `/knowledge?workspace=&q=` | Knowledge pages (by title; `q` finds the ones about a topic) |
| `GET` | `/knowledge/{id}` | A page with its items (`item_list`), revisions and the tasks that shaped it |
| `GET` | `/knowledge/{id}/markdown` | The page as Markdown |
| `GET` | `/knowledge/export.md?workspace=` | Every page of the workspace in one Markdown document |
| `PATCH` | `/knowledge/{id}` | `{"outdated": true}` sets a page aside, `false` makes it current again |
| `GET` | `/decisions?workspace=` | Every decision on threads, pages and brainstorms, newest first |
| `DELETE` | `/knowledge/{id}` | Delete a page (agents write pages; the human can remove one) |
| `GET` | `/tasks/{id}/pages` | The pages a task created or updated |
| `GET` | `/tasks/{id}/messages` | Messages |
| `POST` | `/tasks/{id}/messages` | Message from the human: `{body, to_agent_id?, activity_id?}` (no recipient = everyone) |
| `GET` | `/tasks/{id}/stream?after_id=` | Task SSE stream |

## Activities

| Method | Path | Description |
|---|---|---|
| `GET` | `/tasks/{id}/activities` | Activities in order |
| `POST` | `/tasks/{id}/activities` | `{title, description?, after_activity_id?}` — appended unless `after_activity_id` is given |
| `GET` · `PUT` · `DELETE` | `/tasks/{id}/activities/{activity_id}` | Read, edit (`title`, `description`, `status`, `result`, `assignee_agent_id`), delete |
| `POST` | `/tasks/{id}/activities/reorder` | `{ordered_ids: [...]}` — must list every activity |
| `GET` | `/tasks/{id}/activities/export` | CSV export |

## Streams

The SSE streams emit:

| Event | Data | Meaning |
|---|---|---|
| `state` | `{state}` | The task (or the board) changed: refetch |
| `agents` | `{}` | Agents changed: refetch |
| `activity` | an event | A new feed event (`id` is the cursor for `after_id`) |

## Errors

Errors are `{"detail": "..."}` with status `400` (invalid request), `404` (not found) or `409` (conflict, e.g. an activity already claimed or a task already stopped).
