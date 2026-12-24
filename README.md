<div align="center">

<img src="frontend/src/assets/logo-mark.svg" width="88" alt="Lineo — AI agent coordination and tracking board" />

# Lineo

### Mission control for your AI coding agents

**Coordinate, track and steer Claude Code, opencode and any MCP agent — and their subagents — from one live board.**

<p>
  <a href="https://lineo-labs.github.io/lineo-pm/getting-started/installation"><b>Get started</b></a> ·
  <a href="https://lineo-labs.github.io/lineo-pm/why-lineo">Why Lineo</a> ·
  <a href="https://lineo-labs.github.io/lineo-pm/concepts/board">Concepts</a> ·
  <a href="https://lineo-labs.github.io/lineo-pm/api-reference/mcp">MCP tools</a> ·
  <a href="https://lineo-labs.github.io/lineo-pm/api-reference/rest">REST API</a>
</p>

<p>
  <img src="https://img.shields.io/badge/license-Apache%202.0-blue.svg" alt="Apache 2.0 License" />
  <img src="https://img.shields.io/badge/MCP-server-8576ff" alt="MCP server" />
  <img src="https://img.shields.io/badge/Claude%20Code-plugin-d97757" alt="Claude Code plugin" />
  <img src="https://img.shields.io/badge/opencode-plugin-3dd68c" alt="opencode plugin" />
  <img src="https://img.shields.io/badge/self--hosted-Docker-2496ed" alt="Self-hosted with Docker" />
  <img src="https://img.shields.io/github/stars/lineo-labs/lineo-pm?style=social" alt="GitHub stars" />
</p>

</div>

---

> Your agent has been running for forty minutes. It spawned three subagents.
> **What is it doing right now? Why did it pick that approach? Can you change the plan without killing the run?**
>
> With a terminal scrolling by, you can't answer any of these. With Lineo, you just look at the board.

**Lineo** is an open-source, self-hosted **AI agent orchestration and tracking board**. Agents put their own work on it — tasks, activities, results, reasoning — while they work. You watch every agent and subagent live, and you step in whenever you want: pause, stop, edit the plan, message an agent, or make it wait for your approval at a checkpoint.

It is two things at once:

- 🧠 **The agents' own tracker and memory** — a shared plan that masters and subagents coordinate on, claim work from, and recover from after a context compaction.
- 🎮 **Your remote control** — a human-in-the-loop control surface whose rules are *enforced* by hooks, not politely suggested in a prompt.

---

## 🧵 Work is organized by *task*, not by chat

Every other tool organizes agent history by **session**: one chat, one log, gone when you close the terminal. But real work doesn't fit in one chat. A feature takes three sessions over a week, two different agents, and a dozen subagents.

**Lineo organizes everything by the work itself.**

```
Session logs (everyone else)            Lineo
─────────────────────────────           ─────────────────────────────────────────
chat 2026-12-01  "add oauth…"           TASK  Add OAuth login          ✅ done
chat 2026-12-01  "subagent: tests"        ├─ Explore auth code          Mon · chat A
chat 2026-12-03  "continue oauth"         ├─ Add Google provider        Mon · chat A + 2 subagents
chat 2026-12-03  "why is PKCE…"           ├─ Use PKCE (added by you)    Wed · chat B
chat 2026-12-08  "fix oauth docs"         ├─ Tests                      Wed · chat B
                                          └─ Docs                       Mon next week · chat C
5 transcripts, no outcome                 1 task · 3 chats · 3 agents · 4h12m · full history
```

- **One task, many chats, many agents.** Every session and subagent that touches the work lands in the same task — its activities, results, reasoning and time.
- **Pick it up days later, from a brand-new chat.** Open a new session, ask to continue: the agent calls `join_task` and gets back exactly where the work stopped — the notes, the results of every finished activity, the open to-dos, your last requests. It takes over the activities an old session left half-done. No copy-pasting context, no "let me re-read the codebase".
- **Finished work can be extended.** When a new request continues a task that's already done, the agent reopens it instead of starting from scratch — so the history stays in one place.
- **Questions aren't work — but they're kept.** Only real work becomes a task, so the board stays clean; research and discussions go to a **brainstorm** with the ideas that came out of them.

> Session logs tell you what was *said*. Lineo tells you what was *done* — across every chat it took.

---

## ✨ Why people use Lineo

| The problem | What Lineo does |
|---|---|
| **You can't see the work.** Subagents are a black box; there's no single place saying "this is the task, this step is in progress, by this agent". | Every request becomes a **task** with ordered **activities** on a live board. The master → subagent tree, each agent's to-do list, every tool call and the **reasoning behind every activity** — one click away. |
| **You can't steer without stopping.** Changing the plan means interrupting the agent or waiting for it to finish. | Edit activities, add new ones, send messages, pause or stop. **Changes reach the running agent on its next action** — no restart. |
| **Agents step on each other.** Parallel subagents duplicate work or lose track of who does what. | Activities are **claimed** — no two agents on the same one. Subagents join their master's task automatically and get the results of previous activities handed over. |
| **Agents lose the thread.** Long sessions get compacted; new sessions start from zero. | **Working memory** on the board: progress notes, `my_status`, post-compaction recovery, and `join_task` to resume exactly where any previous session stopped. |
| **Nobody remembers *why*.** Summaries say what was done; the reasons — your requests, the constraints, the options dropped — stay buried in an old chat. | **The conversation is filed under the work.** Your requests and the agents' replies are kept per task and per activity, and any agent can read them back with `get_conversation` — even on a task finished weeks ago. |
| **Nobody knows what got done.** Session logs give you conversations, not outcomes. | An **automatic work log**: every piece of work, its steps, results, branch, model and time spent — plus a daily/weekly/monthly **digest** you never had to write. |

---

## 🚀 Features

### 🗂️ A board that fills itself
- **Agents create the tasks.** An agent gets a request, opens a task with its activities and starts working. Or you write the task and an agent picks it up.
- **Grouped by repository**, detected from the git root — zero setup per project.
- **Auto-labelled** with git branch, model, agent client and session ids. *"Show me everything done on `feature/login`."*
- **Questions stay out.** Agents open a task only when they start changing things; plain questions are just answered.
- **No duplicates.** Starting a task that looks like an open one points the agent to the existing task; you can merge tasks from the UI.

### 🤖 Multi-agent coordination
- **Master + subagents** on the same task, with a live agent tree.
- **Claim-based activities** prevent overlapping work between parallel agents.
- **Agent-to-agent and human-to-agent messages** (`send_message`, `read_messages`).
- **Versioned plans:** every edit bumps the task version, and each agent is told exactly what changed since it last looked — added, modified, removed, and by whom.

### 🎮 Human-in-the-loop steering
- **Pause / stop** a task: the agent's tools are blocked by a `PreToolUse` hook until you resume.
- **Checkpoints:** flag an activity and the agent halts before starting it until you **approve or reject** (with a note).
- **Edit the plan mid-run** — reorder, rewrite, add or remove activities while agents work.
- **Keep going:** a `Stop` hook keeps an agent working while its task still has open activities or unread human messages.

### 🔍 Agent observability & tracking
- **Reasoning per activity:** click any activity to read what each agent and subagent thought, said and did on it.
- **Every tool call**, to-do list and transcript event, streamed live over Server-Sent Events.
- **Timeline** of the whole run.
- **Time tracking:** working time, elapsed time and agent time (parallel subagents add up) — per task, per activity, per agent.

### 🧠 Memory that survives
- `log_progress` notes (done / next / caveats) and `my_status` to recall where you are.
- **Recovery after context compaction**, straight from the board.
- **Resume from any session:** `join_task` takes over activities left in progress by an inactive session and hands over notes, results, open to-dos and your last requests.
- **Extend finished work:** agents reopen completed tasks instead of starting new ones.
- **The conversation behind every task:** your requests (including the ones sent mid-run) and the agents' replies are filed under the task and the activity they belong to — reasoning optional, tool output left out. `get_conversation(task_id=…)` gives any agent the *why* behind past work.
- **Brainstorms for everything that isn't work yet:** research, ideas, taking stock. The conversation is filed automatically, the agent notes ideas, decisions, open questions and references, and when an idea becomes a task the two stay linked. `list_brainstorms` finds the discussion again weeks later.
- **Threads for work that spans many tasks:** a line of work toward a goal, with a living "where we are", planned tasks, open questions and decisions. Every agent on one of its tasks gets the thread's context, and updates it when it finishes.
- **Knowledge pages, the project's manual:** one page per topic — what it is, how it works, decisions with their why, pitfalls, where it lives in the code — written by the agent that finishes a task and handed to the next one that starts related work. Exports to Markdown.

### 📒 Automatic work log & digest
- Per piece of work, not per session: a task can span many sessions and many agents.
- A **daily, weekly or monthly digest** of what changed — by line of work, with the decisions taken, the knowledge updated, the discussions and the tokens — exportable as Markdown, and `get_digest` for agents picking up the work.

---

## 🧩 Works with your agents

| Client | Integration | What you get |
|---|---|---|
| **[Claude Code](https://claude.com/claude-code)** | Plugin (hooks + MCP) — [`integrations/claude-code`](integrations/claude-code) | Full tracking, mid-run change injection, enforced pause/checkpoints, subagent tree, reasoning |
| **[opencode](https://opencode.ai)** | Plugin + MCP — [`integrations/opencode`](integrations/opencode/README.md) | Full tracking and steering |
| **Cursor, Codex, any MCP client** | Streamable HTTP MCP server at `/mcp` | Tasks, activities, messages, memory, checkpoints |

**The easiest setup in the business — one message.** In the repository your agent should work on, tell it:

> Connect this repository to Lineo: read http://localhost:8000/setup and follow the instructions.

The agent figures out which client (and version) it is, installs the right integration — MCP server, plus hooks or plugin where supported — and asks you to restart the session. You never pick a client. The **Connect agents** button in the UI gives you the message ready to copy.

---

## ⚡ Quick Start

**Prerequisites:** Docker and Docker Compose.

```bash
git clone https://github.com/lineo-labs/lineo-pm.git
cd lineo-pm
docker compose -f docker-compose.dev.yml up -d --build
```

| Service | URL |
|---|---|
| Board (UI) | [http://localhost:5173](http://localhost:5173) |
| Backend API docs | [http://localhost:8000/docs](http://localhost:8000/docs) |
| MCP endpoint | `http://localhost:8000/mcp` |

Then connect an agent with the one-liner above — or manually:

```bash
# Claude Code — load the plugin (set LINEO_URL if Lineo isn't on http://localhost:8000)
claude --plugin-dir /path/to/lineo-pm/integrations/claude-code
```

- **opencode** → [integrations/opencode](integrations/opencode/README.md)
- **Any MCP client** → add `http://localhost:8000/mcp` as a Streamable HTTP server, call `register_agent`, then `start_task`.

More in [integrations/README.md](integrations/README.md) and the [Getting Started guide](https://lineo-labs.github.io/lineo-pm/getting-started/installation).

---

## 🏗️ How it works

```mermaid
flowchart LR
    H["👤 You<br/>(web board)"] <-->|REST + SSE| L["Lineo<br/>FastAPI + PostgreSQL"]
    A["🤖 Master agent"] <-->|MCP /mcp| L
    S1["🤖 Subagent"] <-->|MCP /mcp| L
    S2["🤖 Subagent"] <-->|MCP /mcp| L
    A -. hooks .-> K["/api/agent-hooks<br/>Claude Code hook · opencode plugin"]
    K --> L
    A --> S1
    A --> S2
```

Three channels, one source of truth:

| Channel | Used for |
|---|---|
| **MCP server** (`/mcp`) | Agents **act** on the board: `list_tasks`, `start_task`, `join_task`, `get_task`, `finish_task`, `next_activity`, `claim_activity`, `update_activity`, `complete_activity`, `add_activities`, `get_activity`, `get_conversation`, `note_ideas`, `list_brainstorms`, `get_brainstorm`, `join_brainstorm`, `start_thread`, `list_threads`, `get_thread`, `update_thread`, `set_thread`, `plan_tasks`, `search_pages`, `get_page`, `update_page`, `export_pages`, `get_digest`, `wait_for_human`, `log_progress`, `my_status`, `send_message`, `read_messages`, `list_agents`, `get_changes`. Every answer carries a `[LINEO]` notice when the task changed. |
| **Hooks** (`/api/agent-hooks`) | Agent clients **report** automatically — sessions, subagents, tool calls, to-do lists, reasoning and text from the transcript — and Lineo **pushes** your changes and messages back after each tool call. `PreToolUse` blocks an agent whose task is paused, stopped or waiting at a checkpoint; `Stop` keeps it going while work remains. |
| **UI** | You **watch and steer**: board, task view (activities, agents, feed + messages, timeline), activity detail with reasoning — live via Server-Sent Events. |

### A run, end to end

```
You:    "Add OAuth login to the app"
Agent:  start_task → "Add OAuth login"  [1. Explore auth code  2. Add provider  3. Tests  4. Docs]
Agent:  claim #1 … spawns 2 subagents → they join the task, claim #2 and #3 in parallel
You:    (on the board) add activity "Use PKCE", flag #4 as CHECKPOINT
Agents: next tool call → [LINEO] "activity added by human: Use PKCE" → they adapt
Agent:  reaches #4 → held → wait_for_human
You:    approve ✅
Agent:  finish_task → summary, time spent, branch — all in tomorrow's digest
```

---

## ⚙️ Configuration

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | `postgresql+psycopg://lineo:lineo@localhost:5432/lineo` | SQLAlchemy URL (SQLite works too) |
| `LINEO_TOKEN` | empty | Shared secret required on `/mcp` and `/api/agent-hooks` (`Authorization: Bearer …`) |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated UI origins |
| `MCP_ALLOWED_HOSTS` | `127.0.0.1:*,localhost:*,[::1]:*,backend:*,host.docker.internal:*` | Host headers accepted on `/mcp` (`*` disables the check) |

The schema is managed by Alembic and migrated on startup. Older databases are converted automatically: scenario-based ones keep the tasks of their baseline scenario, and projects become tasks on the board (their steps become activities).

**Tests:**

```bash
cd backend && uv run --group dev pytest
```

---

## 📚 Documentation

Full docs at **[lineo-labs.github.io/lineo-pm](https://lineo-labs.github.io/lineo-pm/)**.

| Section | Description |
|---|---|
| [Getting Started](https://lineo-labs.github.io/lineo-pm/getting-started/installation) | Installation, configuration, quick start with a real agent |
| [Why Lineo](https://lineo-labs.github.io/lineo-pm/why-lineo) | The problem, and how Lineo compares |
| [Concepts](https://lineo-labs.github.io/lineo-pm/concepts/board) | Board & tasks, activities, agents, steering, memory & reasoning |
| [Guides](https://lineo-labs.github.io/lineo-pm/guides/connect-claude-code) | Connect Claude Code, opencode and other MCP clients; steering patterns |
| [Architecture](https://lineo-labs.github.io/lineo-pm/architecture/system-overview) | System overview, hooks & MCP, backend, frontend |
| [API Reference](https://lineo-labs.github.io/lineo-pm/api-reference/rest) | REST API, MCP tools, hooks |
| [Contributing](https://lineo-labs.github.io/lineo-pm/contributing/development-setup) | Development setup and project structure |

---

## 🛠️ Technology Stack

| Layer | Technologies |
|---|---|
| **Backend** | FastAPI, SQLAlchemy + Alembic, PostgreSQL, MCP Python SDK |
| **Frontend** | React, TypeScript, Tailwind CSS, Vite |
| **Agents** | Claude Code plugin (hooks + MCP), opencode plugin, any MCP client |
| **Infrastructure** | Docker, Docker Compose |

---

## ❓ FAQ

<details>
<summary><b>What is Lineo in one sentence?</b></summary>

An open-source, self-hosted board for **AI agent coordination and tracking**: coding agents and their subagents plan and log their work on it through MCP, and you watch and steer them in real time.
</details>

<details>
<summary><b>How do I track what Claude Code subagents are doing?</b></summary>

Load the Lineo plugin for Claude Code. Subagents join their master's task automatically; the board shows the agent tree, each subagent's to-do list, tool calls, and the reasoning behind every activity — live.
</details>

<details>
<summary><b>Can an agent resume a task days later, from a different chat?</b></summary>

Yes. History is organized by task, not by session. In any new chat, the agent calls `join_task` on the open (or finished) task and gets back notes, results of completed activities, open to-dos and your last requests — and takes over activities an inactive session left in progress.
</details>

<details>
<summary><b>Can an agent find out why something was done a certain way?</b></summary>

Yes. Lineo keeps the session conversation — your requests and the agents' replies — under each task and activity, including the request that started the task. An agent working on related code calls `get_conversation(task_id=…)` (or `activity_id=…`) and reads the constraints and decisions behind it, without digging through old chats.
</details>

<details>
<summary><b>Can I change an agent's plan without restarting it?</b></summary>

Yes — that's the point. Edit, add or remove activities, or send a message from the board. Running agents receive the change on their next tool call as a `[LINEO]` notice.
</details>

<details>
<summary><b>How is a pause or checkpoint enforced?</b></summary>

By hooks, not by prompting. While a task is paused, stopped or held at a checkpoint, the `PreToolUse` hook blocks the agent's tools until you decide.
</details>

<details>
<summary><b>Does it work with multiple agents in parallel?</b></summary>

Yes. Activities are claimed, so no two agents work on the same one; agents can message each other; and every agent is told what changed in the plan since it last looked.
</details>

<details>
<summary><b>Does my code or data leave my machine?</b></summary>

Lineo is self-hosted: the board, database and MCP server run where you run them. Protect the endpoints with `LINEO_TOKEN` when exposing them beyond localhost.
</details>

<details>
<summary><b>Is it only for Claude Code?</b></summary>

No. Claude Code and opencode have first-class plugins; Cursor, Codex and any other MCP client can use the board through the `/mcp` endpoint.
</details>

---

## 🗺️ Roadmap

- [x] Board of tasks created by agents or by the human, grouped by workspace
- [x] MCP server for agents (tasks, activities, messages, waiting for the human)
- [x] Pause / stop tasks, reasoning and transcript per activity
- [x] Claude Code and opencode integrations with mid-run change injection
- [x] Agent tree, activity feed and real-time timeline
- [x] Checkpoints with human approval, agents' to-do lists, working memory
- [x] Self-service setup: the agent configures its own integration
- [x] Automatic work log: questions vs work, duplicate detection and merge, resume from any session, digest
- [x] Automatic labels (branch, model, client, session) and branch filter; agents reopen finished tasks
- [x] Time tracking per task, activity and agent
- [x] Documentation site for the agent board
- [ ] Topic and free `key:value` labels, full filter bar
- [ ] Production image (single container serving UI + API + MCP)
- [ ] User authentication & per-user tokens

> Earlier versions (scenarios, Monte Carlo, dependency graphs) are available in the git history before the agent rework.

---

## 🤝 Contributing

Contributions are welcome — and yes, you can use your agents to build Lineo while Lineo tracks them. Please read the [contributing guide](https://lineo-labs.github.io/lineo-pm/contributing/development-setup) before opening a pull request.

**Branch model:** `main` is stable; `dev` is active development and the target for all PRs.

1. Branch off `dev` (`feature/...` or `bugfix/...`)
2. Open a pull request against `dev` with a focused, descriptive change
3. After review and merge into `dev`, changes are periodically promoted to `main`

If Lineo helps you keep your agents in line, **⭐ star the repo** — it helps others find it.

---

## 📄 License

Licensed under the [Apache License 2.0](LICENSE).

<sub>Keywords: AI agent orchestration · multi-agent coordination · agent tracking · agent observability · human-in-the-loop · MCP server · Model Context Protocol · Claude Code subagents · Claude Code hooks · opencode · coding agents dashboard · agent kanban · agent task management · agent memory · resume agent sessions · persistent agent context · self-hosted</sub>
