---
description: Set up this project's memory on Lineo - a few pages, the decisions and the work in progress, saved after you approve them
---
The human wants this repository's memory set up on Lineo. New sessions will start from what you save, so keep it short and true. Work in three turns: read and ask, show a draft, save. Nothing is saved before the human approves the draft.

## 1. Read, then ask

- See what Lineo already has: the project map, and `search` for its pages and threads. If there is something, propose only what is missing or wrong.
- Read little: README, `CLAUDE.md` / `AGENTS.md`, the index of the docs, the main configuration files, the last 30 commits or so. Open source files only to check a statement you want to make. Never open files that hold secrets (`.env`, keys, credentials).
- Then ask these three questions in one message, in the human's language, and end your turn. Make them concrete with what you read, and say that any of them can be skipped:
  1. What are you working on now, and what is still missing?
  2. Which choices should not be reopened, and why were they made?
  3. Where do people or agents usually trip in this project?

## 2. Show the draft

Write it in the chat, then ask if you can save it, and end your turn:

- **Description**: what the project is and for whom, one or two sentences (at most 400 characters). Not where the work stands: that changes, and goes in the threads.
- **Pages**: 2 to 5, one topic each (e.g. architecture, how to run and test it, a central part of the domain). For each: what it is, how it works now, decisions with their why, pitfalls, and the files it comes from. A few lines, not a chapter.
- **Threads**: one for each line of work the human named: the goal, where it stands, what is missing. None if they named none.

Rules:

- A why is written in the repository or comes from the human. If you don't know it, leave it out or list it as an open question: never guess it.
- Say what is hard to find by reading the code. Don't copy `CLAUDE.md` or the README: point to them.
- No tasks from the commit history, no passwords, keys or personal data.

## 3. Save, once the human approves

Apply their corrections first. If they say no, save nothing.

1. `start_task` "Set up the project memory" with one activity, so every entry has a source.
2. `describe_project` with the description.
3. `update_page` for each page: `title`, `what`, `how`, and in `add` its decisions, pitfalls, code pointers and open questions.
4. `start_thread` for each line of work (`title`, `goal`), then `update_thread` with its `summary` and `missing`.
5. `complete_activity`, then `finish_task`. The pages it proposes are the ones you just wrote: leave them.

End with one short message: what you saved, and that the human can read and correct it on the board.
