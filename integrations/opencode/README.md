# Lineo for opencode

Quickest way: ask opencode to the same message as every other agent: *"Connect this repository to Lineo: read http://localhost:8000/setup and follow the instructions."*. Or manually:

1. Copy `lineo.js` into the repository the agents work on:

   ```bash
   mkdir -p .opencode/plugin && cp /path/to/lineo-pm/integrations/opencode/lineo.js .opencode/plugin/
   ```

2. Add the MCP server to `opencode.json` (see `opencode.example.json`).

3. Start opencode:

   ```bash
   export LINEO_URL=http://localhost:8000
   opencode
   ```

What the plugin does:

- `session.created`: registers the session (child sessions are registered as subagents of their parent) and injects the protocol and plan as a message.
- `tool.execute.before`: blocks every non-Lineo tool while the agent is held at a checkpoint.
- `tool.execute.after`: logs the tool call and appends the `[LINEO]` notice (plan diff, human messages) to the tool output the model reads.
- `session.idle`: asks Lineo whether the agent may stop; if not, sends the reason as a new prompt (once in a row).

The plugin targets the opencode plugin API (`@opencode-ai/plugin`); event and SDK shapes may change between opencode releases.
