<div align="center">

<img src="frontend/src/assets/logo-mark.svg" width="88" alt="Lineo: project memory for AI coding agents" />

# Lineo

### Sessions end. The work doesn't.

**Project memory for coding agents, built around tasks instead of chats.**<br/>
It fills up while your agents work, so any new session knows what was done, what was decided and why, and what's left.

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

<br/>

<img src="docs/public/demo.gif" width="860" alt="A first chat retries declined cards and mentions what comes next. Lineo keeps the decision with its why. A new chat, asked what's next, answers: pay on delivery, ahead of PayPal, because a third of the customers don't have a card." />

<sub>Answers from real Claude Code chats, shortened. <a href="docs/demo/README.md">How it was made</a></sub>

</div>

### Try it on your repo

**1. Start Lineo** (you need Docker):

```bash
git clone https://github.com/lineo-labs/lineo-pm.git && cd lineo-pm
docker compose -f docker-compose.dev.yml up -d --build
```

**2. Tell your agent**, in the repository it works on:

> Connect this repository to Lineo: read http://localhost:8000/setup and follow the instructions.

Restart the session, type `/lineo-init`, and watch the work appear at [localhost:5173](http://localhost:5173).

---

## Monday morning, new chat

You open a fresh session and type *"let's continue the rate limiting"*. Before your agent reads a single file, it already has this:

```
PROJECT MAP — shop: Online shop, FastAPI backend and React UI.
~n = tokens to open it with open_item(ref)

OPEN TASKS
  t12 Rate limiting on the API — in_progress 2/5  ~210

LINES OF WORK
  th2 Public API — 3/6 tasks done: missing: limits per key, then the usage page  ~480

RECENT DECISIONS
  - Limits per API key, not per IP: customers share proxies (b7)

KNOWLEDGE
  p3 Authentication  ~280
```

It joins task 12, gets the notes and results the last session left, and picks up at step 3. You didn't explain the project again. You didn't write any of this down either.

## Why tasks, not sessions

A chat is a bad unit of memory. One feature takes five chats; one chat touches three features. Remember by session, and the story of the work is scattered across transcripts.

Lineo remembers by **task**. Sessions, subagents and different clients come and go; the task stays, and everything about it lands in one place.

```
 chat 1 (Claude Code) ──┐
 chat 2 (opencode)   ───┼──►  TASK  rate limiting  ──►  what was asked · steps and results
 subagent            ───┤      on THREAD  public API     decisions and their why · what's left
 chat 3, next week   ───┘
```

## It fills up while they work

You don't take notes, tag anything or keep a status file.

| | What is kept | How |
|---|---|---|
| **By itself** | Your requests, the agents' replies, tool calls, time and tokens, filed under the task and step they belong to | Hooks (Claude Code) or plugin (opencode) |
| **By the agent, as it goes** | Tasks, steps, results, progress notes | MCP tools |
| **By the agent, when Lineo asks** | At the end of a task: where the line of work stands, what's missing, and the **knowledge pages** the task may have made out of date | `finish_task` points at the pages to update |
| **When you connect a repository** | What the project is, a few knowledge pages, the work in progress, approved by you | `/lineo-init` |
| **When you say so** | A discussion worth keeping, distilled into ideas, decisions and open questions | `/brainstorm` |

## Why choose Lineo as your project memory

- 🧭 **It remembers why.** Decisions and pitfalls link back to the task or discussion they came from. You can check them, not just trust them.
- 📍 **It knows where you are.** Not only facts about the project: what's done, what's in progress, what's missing.
- 🪶 **It doesn't flood the context.** A new session gets a map of at most about 500 tokens, however big the project is, and opens only what it needs. Lineo shows you its own share of the tokens.
- 👀 **You can see it and fix it.** The memory is a live board, not a hidden store. Read it, correct it, and steer the agents while they run.
- 🔌 **It isn't tied to one agent.** Claude Code, opencode and any MCP client share the same memory.
- 🏠 **It's yours.** Self-hosted, open source, on your own database. Knowledge pages export to Markdown.

### Does it help? We tried

We asked the same four questions in 24 fresh Claude Code chats on this repository, half with Lineo and half without:

- **Picking up the work:** with Lineo, every chat named the next step we had decided on. Without it, none did.
- **A page we had removed on purpose:** with Lineo, every chat said so, with the reason, before planning it again. Without it, none knew.
- **Questions the code can answer:** no difference in quality. Lineo helps with what the code doesn't say.

It's a small test, on Lineo's own project, with questions we chose and graded ourselves. [Method, results and limits →](docs/memory-test/README.md)

**When you don't need it:** for a small project or work that fits in one chat, a `CLAUDE.md` or `AGENTS.md` is enough. Lineo doesn't store your personal preferences across projects, and it needs a server running (Docker and a database). [More on when to choose it →](https://lineo-labs.github.io/lineo-pm/why-lineo)

## And you're in control while they run

The same board that remembers the work shows it live:

- **Watch** the steps, the master → subagent tree, and what each agent thought and did on every step.
- **Steer** by editing the plan or messaging an agent: it hears you on its next action, no restart.
- **Hold** a task with pause or stop. With Claude Code and opencode the agent's tools are blocked, not just asked to wait.

## What the setup does

After the [two steps above](#try-it-on-your-repo), the agent works out which client it is, installs the right integration (MCP server, plus hooks or plugin where supported) and asks you to restart the session. After the restart, type `/lineo-init`: the agent reads the basics, asks what the code doesn't say, and saves the first pages once you approve them. The **Connect agents** button in the UI gives you the message ready to copy.

| Service | URL |
|---|---|
| UI | [http://localhost:5173](http://localhost:5173) |
| Backend API docs | [http://localhost:8000/docs](http://localhost:8000/docs) |
| MCP endpoint | `http://localhost:8000/mcp` |

Manual setup and other clients: [integrations/README.md](integrations/README.md) and the [Getting Started guide](https://lineo-labs.github.io/lineo-pm/getting-started/installation).

## What the memory is made of

```
 brainstorm ──►  thread  ──►  task  ──►  activities
  ideas and      a line of    the work    its steps
  decisions      work
                                │
                                └──►  knowledge pages: what the project knows now
```

| | What it is | |
|---|---|---|
| **Task** | A piece of work, started by an agent or written by you. The unit everything else hangs on. Questions are not work: they don't become tasks. | [Board & tasks](https://lineo-labs.github.io/lineo-pm/concepts/board) |
| **Activity** | A step of a task, claimed by one agent, with its result. | [Activities](https://lineo-labs.github.io/lineo-pm/concepts/activities) |
| **Thread** | A line of work across many tasks: the goal, where it stands, what's missing. | [Threads](https://lineo-labs.github.io/lineo-pm/concepts/threads) |
| **Knowledge page** | The manual, one topic per page: how it works now, decisions, pitfalls, where it lives in the code. | [Knowledge pages](https://lineo-labs.github.io/lineo-pm/concepts/knowledge) |
| **Brainstorm** | A discussion you chose to keep with `/brainstorm`. | [Brainstorms](https://lineo-labs.github.io/lineo-pm/concepts/brainstorms) |
| **Project map** | The index of all this that a new session starts with. | [Memory](https://lineo-labs.github.io/lineo-pm/concepts/memory#the-project-map) |

## Works with your agents

| Client | Integration | What you get |
|---|---|---|
| **[Claude Code](https://claude.com/claude-code)** | Hooks + MCP — [`integrations/claude-code`](integrations/claude-code) | Everything: automatic conversation log, live steering, enforced holds, subagent tree, reasoning, tokens |
| **[opencode](https://opencode.ai)** | Plugin + MCP — [`integrations/opencode`](integrations/opencode/README.md) | Everything (tokens included) |
| **Cursor, Codex, any MCP client** | Streamable HTTP MCP server at `/mcp` | The shared memory and the board: tasks, threads, knowledge, brainstorms, messages. Without hooks there is no automatic conversation log, and pause and stop are requests, not blocks |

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

- [ ] Periodic check of knowledge pages (files gone, contradictions)
- [ ] Production image (single container serving UI + API + MCP)
- [ ] User authentication & per-user tokens

## Contributing

Contributions are welcome — and yes, you can use your agents to build Lineo while Lineo tracks them. Read the [contributing guide](https://lineo-labs.github.io/lineo-pm/contributing/development-setup) first.

**Branch model:** `main` is stable; `dev` is active development and the target for all PRs. Branch off `dev` (`feature/...` or `bugfix/...`), open a focused pull request against `dev`; `dev` is periodically promoted to `main`.

If you are done explaining your project to every new chat, **⭐ star the repo**: it helps others find it.

## License

Licensed under the [Apache License 2.0](LICENSE).

<sub>Keywords: project memory for AI agents · agent memory · task-centric memory · AI agent orchestration · multi-agent coordination · agent tracking · agent observability · human-in-the-loop · MCP server · Model Context Protocol · Claude Code subagents · Claude Code hooks · opencode · coding agents dashboard · agent knowledge base · LLM wiki · resume agent sessions · persistent agent context · token usage · self-hosted</sub>
