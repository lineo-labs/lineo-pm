<div align="center">

<img src="frontend/src/assets/logo-mark.svg" width="88" alt="Lineo — the board and the memory of your AI coding agents" />

# Lineo

### Where the work with your AI agents becomes visible, steerable — and remembered

**A self-hosted board for Claude Code, opencode and any MCP agent: watch them work, steer them while they run, and keep everything they did, discussed and learned.**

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

## The problem

Coding agents now work for hours, spawn subagents and span many chats. Three things break:

- **You can't see the work.** A terminal scrolls by; subagents are a black box.
- **You can't steer without stopping.** Changing the plan means interrupting the agent or waiting for it to end.
- **Nobody remembers.** Next week, in a new chat, an agent rediscovers the project from scratch — what was done, what was decided, and *why*, stay buried in old sessions.

## What Lineo does

Agents put their own work on a shared board, through MCP and hooks, while they work. You watch it live and step in whenever you want. And everything they do, discuss and learn is kept — organized so the next agent gets it without asking.

```
 you talk with an agent ──► brainstorm ──► thread ──► task ──► activities
         ▲                 (ideas,        (a line    (the      (the steps,
         │                  decisions)     of work)   work)     claimed by agents)
         │                                                          │
         └──────── knowledge pages · conversation · digest ◄────────┘
                   what the next agent and you get back
```

| | |
|---|---|
| 👀 **See** | A live board of tasks and their activities, the master → subagent tree, what each agent thought and did on each step, time and **tokens** per task and activity. |
| 🎮 **Steer** | Edit the plan, message an agent, pause or stop a task, put a **checkpoint** before a step — changes reach the running agent on its next action. Holds are enforced by hooks, not suggested in a prompt. |
| 🧠 **Remember** | The **conversation** behind every task; **brainstorms** that keep your discussions and distill them into ideas and decisions; **threads** that hold a line of work and its "where we are"; **knowledge pages** — the project's manual, written by the agent that finishes a task; a **digest** of what changed. |

## A day with Lineo

1. **You think out loud.** "How should agents remember past work?" — the agent answers; type `/brainstorm` and Lineo files the discussion as a **brainstorm**, and the agent notes the ideas, decisions and open questions that come out of it.
2. **It becomes a plan.** *Turn into a thread*: "Lineo as a memory", with a goal and a few planned tasks.
3. **An agent works.** It starts a task on the thread, gets the thread's goal and what the other tasks produced, claims activities, spawns subagents. You watch the board, add an activity, put a checkpoint before the risky step, approve it.
4. **It closes the loop.** On `finish_task` Lineo asks it to update the thread's "where we are" and the **knowledge page** the task changed.
5. **Tomorrow, a new chat.** "Let's continue the memory work" — the agent finds the thread, joins the next task, and gets the decisions, the pitfalls and the code pointers before touching anything.
6. **Friday.** The **digest** tells the week by line of work — tasks, decisions, pages, open questions, tokens — ready to paste in a report.

## Quick start

**Prerequisites:** Docker and Docker Compose.

```bash
git clone https://github.com/lineo-labs/lineo-pm.git
cd lineo-pm
docker compose -f docker-compose.dev.yml up -d --build
```

Open the board at **[http://localhost:5173](http://localhost:5173)**. Then, in the repository your agent should work on, tell it:

> Connect this repository to Lineo: read http://localhost:8000/setup and follow the instructions.

The agent works out which client it is, installs the right integration (MCP server, plus hooks or plugin where supported) and asks you to restart the session. The **Connect agents** button in the UI gives you the message ready to copy.

| Service | URL |
|---|---|
| Board (UI) | [http://localhost:5173](http://localhost:5173) |
| Backend API docs | [http://localhost:8000/docs](http://localhost:8000/docs) |
| MCP endpoint | `http://localhost:8000/mcp` |

Manual setup and other clients: [integrations/README.md](integrations/README.md) and the [Getting Started guide](https://lineo-labs.github.io/lineo-pm/getting-started/installation).

## The concepts

| | What it is | |
|---|---|---|
| **Task** | A piece of work, started by an agent or written by you. Questions are not work: they don't become tasks. | [Board & tasks](https://lineo-labs.github.io/lineo-pm/concepts/board) |
| **Activity** | An ordered step of a task, claimed by one agent; can be a checkpoint waiting for your approval. | [Activities](https://lineo-labs.github.io/lineo-pm/concepts/activities) |
| **Brainstorm** | A discussion outside tasks you keep with `/brainstorm [topic]`, distilled by the agent into ideas, decisions, questions. | [Brainstorms](https://lineo-labs.github.io/lineo-pm/concepts/brainstorms) |
| **Thread** | A line of work toward a goal across many tasks, with a living "where we are". | [Threads](https://lineo-labs.github.io/lineo-pm/concepts/threads) |
| **Knowledge page** | What the project knows about one topic: how it works, decisions and their why, pitfalls, code. | [Knowledge pages](https://lineo-labs.github.io/lineo-pm/concepts/knowledge) |
| **Digest** | What changed in a period, by line of work. | [Board & tasks](https://lineo-labs.github.io/lineo-pm/concepts/board) |

## Works with your agents

| Client | Integration | What you get |
|---|---|---|
| **[Claude Code](https://claude.com/claude-code)** | Hooks + MCP — [`integrations/claude-code`](integrations/claude-code) | Everything: tracking, live steering, enforced holds, subagent tree, reasoning, conversation, tokens |
| **[opencode](https://opencode.ai)** | Plugin + MCP — [`integrations/opencode`](integrations/opencode/README.md) | Everything (tokens included) |
| **Cursor, Codex, any MCP client** | Streamable HTTP MCP server at `/mcp` | Tasks, activities, brainstorms, threads, knowledge, messages, checkpoints |

Three channels, one source of truth: agents **act** through the MCP server, their clients **report** through hooks (and Lineo pushes your changes back after each tool call), you **watch and steer** in the UI, live over Server-Sent Events. Lineo measures its own share of the tokens, so you can see what the protocol costs. → [How it works](https://lineo-labs.github.io/lineo-pm/architecture/system-overview)

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | `postgresql+psycopg://lineo:lineo@localhost:5432/lineo` | SQLAlchemy URL (SQLite works too) |
| `LINEO_TOKEN` | empty | Shared secret required on `/mcp` and `/api/agent-hooks` (`Authorization: Bearer …`) |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated UI origins |
| `MCP_ALLOWED_HOSTS` | `127.0.0.1:*,localhost:*,[::1]:*,backend:*,host.docker.internal:*` | Host headers accepted on `/mcp` (`*` disables the check) |

The schema is managed by Alembic and migrated on startup. Tests: `cd backend && uv run --group dev pytest`.

Lineo is self-hosted: the board, the database and the MCP server run where you run them. Protect the endpoints with `LINEO_TOKEN` when exposing them beyond localhost.

## Documentation

Full docs at **[lineo-labs.github.io/lineo-pm](https://lineo-labs.github.io/lineo-pm/)** — [getting started](https://lineo-labs.github.io/lineo-pm/getting-started/installation), [concepts](https://lineo-labs.github.io/lineo-pm/concepts/board), [guides](https://lineo-labs.github.io/lineo-pm/guides/connect-claude-code), [architecture](https://lineo-labs.github.io/lineo-pm/architecture/system-overview), [API reference](https://lineo-labs.github.io/lineo-pm/api-reference/rest) (REST, MCP tools, hooks).

## Roadmap

- [ ] Lighter protocol: fewer MCP tools, shorter answers
- [ ] Periodic check of knowledge pages (files gone, contradictions)
- [ ] Production image (single container serving UI + API + MCP)
- [ ] User authentication & per-user tokens

## Contributing

Contributions are welcome — and yes, you can use your agents to build Lineo while Lineo tracks them. Read the [contributing guide](https://lineo-labs.github.io/lineo-pm/contributing/development-setup) first.

**Branch model:** `main` is stable; `dev` is active development and the target for all PRs. Branch off `dev` (`feature/...` or `bugfix/...`), open a focused pull request against `dev`; `dev` is periodically promoted to `main`.

If Lineo helps you keep your agents in line, **⭐ star the repo** — it helps others find it.

## License

Licensed under the [Apache License 2.0](LICENSE).

<sub>Keywords: AI agent orchestration · agent memory · multi-agent coordination · agent tracking · agent observability · human-in-the-loop · MCP server · Model Context Protocol · Claude Code subagents · Claude Code hooks · opencode · coding agents dashboard · agent knowledge base · LLM wiki · resume agent sessions · persistent agent context · token usage · self-hosted</sub>
