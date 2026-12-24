---
title: REST API
---

# REST API

All endpoints are under `/api`. Interactive docs (OpenAPI) are at `http://localhost:8000/docs`. Timestamps are UTC without a timezone suffix.

## Board

| Method | Path | Description |
|---|---|---|
| `GET` | `/tasks?workspace=&status=&label=` | The board: tasks with `activities_total`, `activities_done`, `current_activity`, `waiting_approval`, `agent_ids`, `labels`, `elapsed_seconds`, `work_seconds`, `agent_seconds`. `status` accepts a comma separated list; `label=branch:main` is repeatable (AND across keys, OR among values of one key). |
| `GET` | `/labels/{key}?workspace=` | Values of a label (e.g. `branch`) with their number of tasks |
| `POST` | `/tasks` | Create a task as the human: `{title, description?, workspace?, activities?: [{title, description?, checkpoint?}]}` |
| `GET` | `/workspaces` | Known workspaces |
| `GET` | `/digest?days=&workspace=` | What the agents did in the last `days` days, task by task (activities, results, agents, requests) |
| `GET` | `/digest.md?days=&workspace=` | The same digest as Markdown |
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
| `GET` | `/tasks/{id}/conversation?activity_id=&thinking=` | The session conversation behind the task: requests (`prompt`) and replies (`said`, `thinking` if asked), oldest first |
| `GET` | `/tasks/{id}/conversation.md?activity_id=&thinking=` | The same as readable text |
| `GET` | `/brainstorms?workspace=&q=&since=&include_untitled=` | Brainstorms with notes, message count and the tasks that came out of them, newest first |
| `GET` | `/brainstorms/{id}` | One brainstorm, with the `sessions` that started and continued it |
| `PATCH` | `/brainstorms/{id}` | Rename (`title`) or archive (`status`: `open` / `archived`) |
| `PUT` | `/tasks/{id}` with `brainstorm_id` | Link the task to a brainstorm (`null` unlinks) |
| `DELETE` | `/brainstorms/{id}` | Delete it with notes and conversation (its tasks stay) |
| `POST` | `/brainstorms/{id}/notes` | Add a note `{kind, text}` as the human |
| `GET` | `/brainstorms/{id}/conversation?thinking=` | Its requests and replies, oldest first |
| `GET` | `/brainstorms/{id}/conversation.md?thinking=` | Notes, tasks and conversation as text |
| `GET` | `/tasks/{id}/messages` | Messages |
| `POST` | `/tasks/{id}/messages` | Message from the human: `{body, to_agent_id?, activity_id?}` (no recipient = everyone) |
| `GET` | `/tasks/{id}/stream?after_id=` | Task SSE stream |

## Activities

| Method | Path | Description |
|---|---|---|
| `GET` | `/tasks/{id}/activities` | Activities in order |
| `POST` | `/tasks/{id}/activities` | `{title, description?, after_activity_id?, checkpoint?}` — appended unless `after_activity_id` is given |
| `GET` · `PUT` · `DELETE` | `/tasks/{id}/activities/{activity_id}` | Read, edit (`title`, `description`, `status`, `result`, `assignee_agent_id`, `checkpoint`), delete |
| `POST` | `/tasks/{id}/activities/reorder` | `{ordered_ids: [...]}` — must list every activity |
| `POST` | `/tasks/{id}/activities/{activity_id}/approve` | Approve a pending checkpoint |
| `POST` | `/tasks/{id}/activities/{activity_id}/reject` | `{note?}` — reject a pending checkpoint |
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
