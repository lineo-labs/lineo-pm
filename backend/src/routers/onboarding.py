"""Self-service setup instructions that an agent can read and follow.

Tell any agent "read <lineo>/setup and follow it": one page for every client.
The agent identifies itself (Claude Code, opencode, any other MCP client) and
follows its section to register the Lineo MCP server and, when supported, the
hooks. Served outside /api so the URL stays short.
"""

from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse

from src.db.database import BACKEND_DIR

router = APIRouter(tags=["setup"])

INTEGRATIONS_DIR = BACKEND_DIR.parent / "integrations"

CLAUDE_EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "SubagentStart",
                 "SubagentStop", "Stop", "SessionEnd"]
MATCHER_EVENTS = {"PreToolUse", "PostToolUse"}


def _base_url(request: Request) -> str:
    return str(request.base_url).rstrip("/")


def _hook_command(event: str) -> str:
    return f'node "$CLAUDE_PROJECT_DIR/.claude/lineo-hook.mjs" {event}'


def _claude_settings(base: str) -> str:
    import json

    hooks = {}
    for event in CLAUDE_EVENTS:
        entry: dict = {"hooks": [{"type": "command", "command": _hook_command(event), "timeout": 10}]}
        if event in MATCHER_EVENTS:
            entry = {"matcher": "*", **entry}
        hooks[event] = [entry]
    return json.dumps({"env": {"LINEO_URL": base}, "hooks": hooks}, indent=2)


def _claude_mcp(base: str, token: bool) -> str:
    import json

    server: dict = {"type": "http", "url": f"{base}/mcp"}
    if token:
        server["headers"] = {"Authorization": "Bearer ${LINEO_TOKEN}"}
    return json.dumps({"mcpServers": {"lineo": server}}, indent=2)


def _opencode_mcp(base: str, token: bool) -> str:
    import json

    server: dict = {"type": "remote", "url": f"{base}/mcp", "enabled": True}
    if token:
        server["headers"] = {"Authorization": "Bearer {env:LINEO_TOKEN}"}
    return json.dumps({"mcp": {"lineo": server}}, indent=2)


INTRO = """Lineo is the board where the human watches and steers you and your subagents: every piece of
work is a task with its activities. Once connected you receive the board at every session start."""

MERGE_RULE = """Work in the root of the current repository. **Merge** into existing files, never drop keys that are
already there; if a `lineo` entry already exists, replace only that entry."""


def _claude_section(base: str, token: bool) -> str:
    return f"""## Claude Code

1. Hook script:

   ```bash
   mkdir -p .claude/commands && curl -fsS {base}/setup/claude/lineo-hook.mjs -o .claude/lineo-hook.mjs
   for c in brainstorm lineo-init; do curl -fsS {base}/setup/commands/$c.md -o .claude/commands/$c.md; done
   ```

   The other files are two commands for the human: `/brainstorm [topic]` keeps a conversation,
   `/lineo-init` sets up the project's memory.

2. MCP server — merge into `.mcp.json`:

   ```json
{_indent(_claude_mcp(base, token))}
   ```

3. Hooks — merge the `env` key and these hooks into `.claude/settings.json` (keep any hooks already
   configured for the same events, append to their lists):

   ```json
{_indent(_claude_settings(base))}
   ```

   The hook script needs only Node (already there with Claude Code) and fails open: if Lineo is down
   it does nothing.

4. Restart: the human must **restart the Claude Code session** and approve the `lineo` MCP server and
   the hooks when asked. The same hooks can go in `~/.claude/settings.json` (with the script in
   `~/.claude/`, the commands in `~/.claude/commands/`) to connect every repository at once.{_token_note(token)}
"""


def _opencode_section(base: str, token: bool) -> str:
    return f"""## opencode

1. Plugin:

   ```bash
   mkdir -p .opencode/plugin .opencode/command && curl -fsS {base}/setup/opencode/lineo.js -o .opencode/plugin/lineo.js
   for c in brainstorm lineo-init; do curl -fsS {base}/setup/commands/$c.md -o .opencode/command/$c.md; done
   ```

   The other files are two commands for the human: `/brainstorm [topic]` keeps a conversation,
   `/lineo-init` sets up the project's memory.

2. MCP server — merge into `opencode.json`:

   ```json
{_indent(_opencode_mcp(base, token))}
   ```

3. Environment: the plugin reads `LINEO_URL={base}`{" and `LINEO_TOKEN`" if token else ""}. Add it to the
   environment opencode starts with (e.g. a `.envrc`), or ask the human to export it.

4. Restart: the human must **restart opencode** for the plugin to load.{_token_note(token)}
"""


def _generic_section(base: str, token: bool) -> str:
    auth = ' with the header `Authorization: Bearer <LINEO_TOKEN>`' if token else ""
    return f"""## Any other agent (MCP client)

1. Register Lineo as a **Streamable HTTP** MCP server named `lineo` at `{base}/mcp`{auth}, in the
   configuration file your client uses for MCP servers. Common locations: Cursor `.cursor/mcp.json`,
   Gemini CLI `.gemini/settings.json`, Codex `~/.codex/config.toml`, VS Code `.vscode/mcp.json`. If you
   are not sure where your client reads MCP servers from, don't guess: give the human the URL above
   and ask them to add it.

2. If your client supports lifecycle hooks, you may forward them as JSON to
   `POST {base}/api/agent-hooks/<client>/<event>` (events: SessionStart, UserPromptSubmit, PreToolUse,
   PostToolUse, Stop). Otherwise skip this: Lineo works through MCP alone, without pausing you or
   reading your reasoning.

3. At the start of each session, call `register_agent` (with your name and the repository name as
   `workspace`) and pass the returned `agent_key` to every Lineo tool.

4. Restart: the human must restart the agent for the MCP server to load.

5. Your client has no `/lineo-init` command. To set up the project's memory after the restart, the human
   can tell you: "read {base}/setup/commands/lineo-init.md and follow it".
"""


def _indent(text: str, spaces: int = 3) -> str:
    return "\n".join(" " * spaces + line for line in text.splitlines())


def _token_note(token: bool) -> str:
    return ("\n\n   `LINEO_TOKEN` must be set in the environment the agent runs in: the server requires it."
            if token else "")


def _footer(base: str) -> str:
    return f"""## Finally

1. Verify that Lineo answers: `curl -fsS {base}/health` must print `{{"status":"ok"}}`.
2. Tell the human, in one short message, which agent you identified yourself as, which files you
   changed, and that they must restart the session (and approve the `lineo` MCP server / hooks if asked).
   Add that Lineo's memory of this project may still be empty: after the restart `/lineo-init` prepares it
   with them (a few questions, and nothing is saved before they approve it).
"""


def _page(base: str, token: bool, client: str | None) -> str:
    sections = {"claude": _claude_section, "opencode": _opencode_section, "other": _generic_section}
    if client in sections:
        return "\n\n".join(["# Connect this repository to Lineo", INTRO, MERGE_RULE,
                              sections[client](base, token), _footer(base)])
    return "\n\n".join([
        "# Connect this repository to Lineo",
        INTRO,
        """## First: which agent are you?

You know which agent you are from your own instructions; the human doesn't have to tell you.
Follow **only** the matching section below:

- **Claude Code** (Anthropic's CLI; its shells have `CLAUDECODE=1`) → section *Claude Code*
- **opencode** → section *opencode*
- **anything else** (Cursor, Codex, Gemini CLI, Copilot, a custom MCP client…) → section *Any other agent*

Also check your version (e.g. `claude --version`, `opencode --version`): if your section lists variants
for different versions, follow the one that matches. The human sends every agent this same page.""",
        MERGE_RULE,
        _claude_section(base, token),
        _opencode_section(base, token),
        _generic_section(base, token),
        _footer(base),
    ])


@router.get("/setup", response_class=PlainTextResponse)
def setup_instructions(request: Request, client: str | None = Query(None, pattern="^(claude|opencode|other)$")):
    """Markdown instructions an agent follows to connect its repository to Lineo.

    One page for every client: the agent identifies itself and follows its section.
    `client` narrows the page to one section.
    """
    from src.setup import setup

    page = _page(_base_url(request), bool(setup.LINEO_TOKEN), client)
    return PlainTextResponse(page, media_type="text/markdown; charset=utf-8")


@router.get("/setup/claude/lineo-hook.mjs", response_class=PlainTextResponse)
def claude_hook_script():
    """The Claude Code hook script."""
    return _integration_file("claude-code", "scripts", "lineo-hook.mjs")


@router.get("/setup/opencode/lineo.js", response_class=PlainTextResponse)
def opencode_plugin():
    """The opencode plugin file."""
    return _integration_file("opencode", "lineo.js")


@router.get("/setup/commands/{name}.md", response_class=PlainTextResponse)
def command(name: Literal["brainstorm", "lineo-init"]):
    """A command the human can type (same file for Claude Code and opencode)."""
    return _integration_file("claude-code", "commands", f"{name}.md", media_type="text/markdown; charset=utf-8")


def _integration_file(*parts: str, media_type: str = "text/javascript; charset=utf-8") -> PlainTextResponse:
    path: Path = INTEGRATIONS_DIR.joinpath(*parts)
    if not path.is_file():
        raise HTTPException(status_code=404, detail=f"{'/'.join(parts)} not found on the server")
    return PlainTextResponse(path.read_text(), media_type=media_type)
