// Lineo plugin for opencode.
//
// Copy (or symlink) this file to `.opencode/plugin/lineo.js` in the repository the agents
// work on (set LINEO_URL / LINEO_TOKEN if needed) and add the MCP server to opencode.json,
// see README.md in this folder.
//
// It mirrors the Claude Code hooks: sessions and subagent sessions (child sessions) are
// registered, tool calls are logged, what the agent writes and reasons is forwarded, task
// changes and human messages are appended to the next tool output, tools are blocked while
// the human holds the agent, and an idle session is nudged to continue when its task needs it.

const LINEO_URL = process.env.LINEO_URL || "http://localhost:8000";
const TOKEN = process.env.LINEO_TOKEN;
let WORKSPACE;
let BRANCH;
const models = new Map(); // sessionID -> model id
// how long the agent may wait for Lineo: little around each tool
const TIMEOUTS = { PreToolUse: 1500, PostToolUse: 2000 };
const INPUT_FIELDS = ["command", "file_path", "path", "pattern", "url", "description", "prompt"];
const MAX_UNSENT = 200;
const unsent = []; // transcript entries Lineo did not get: sent again after the next one that arrives

// Only what Lineo reads of a tool call: a line to show and the to-do list, never the content it writes.
function slim(args = {}) {
  const out = {};
  for (const field of [...INPUT_FIELDS, "filePath"]) {
    if (typeof args[field] === "string") out[field === "filePath" ? "file_path" : field] = args[field].slice(0, 300);
  }
  if (Array.isArray(args.todos)) out.todos = args.todos;
  return out;
}

async function sendTranscript(payload) {
  if ((await send("Transcript", payload)) === null) {
    unsent.push(payload);
    if (unsent.length > MAX_UNSENT) unsent.shift();
    return;
  }
  while (unsent.length) {
    if ((await send("Transcript", unsent[0])) === null) return;
    unsent.shift();
  }
}

/** Lineo's answer; {} when it can't be reached (null for a transcript, to send it again). */
async function send(event, payload) {
  const failed = event === "Transcript" ? null : {};
  const headers = { "Content-Type": "application/json" };
  if (TOKEN) headers["Authorization"] = `Bearer ${TOKEN}`;
  payload = { workspace: WORKSPACE, branch: BRANCH, model: models.get(payload.session_id), ...payload };
  try {
    const response = await fetch(`${LINEO_URL}/api/agent-hooks/opencode/${event}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...payload, hook_event_name: event }),
      signal: AbortSignal.timeout(TIMEOUTS[event] ?? 5000),
    });
    if (response.ok) return await response.json();
    return response.status >= 500 ? failed : {};
  } catch {
    return failed; // Lineo down: never break the agent
  }
}

export const LineoPlugin = async ({ client, directory, worktree, $ }) => {
  const refreshBranch = async () => {
    try {
      BRANCH = (await $`git -C ${worktree || directory || process.cwd()} rev-parse --abbrev-ref HEAD`.quiet().text()).trim() || undefined;
    } catch {
      BRANCH = undefined;
    }
  };
  await refreshBranch();
  WORKSPACE = String(worktree || directory || process.cwd()).replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  const parents = new Map(); // sessionID -> parentID
  const callArgs = new Map(); // callID -> tool arguments, from "before" to "after"
  const nudged = new Set(); // sessions already asked to continue since their last tool call

  const inject = async (sessionID, text) => {
    try {
      await client.session.prompt({
        path: { id: sessionID },
        body: { noReply: true, parts: [{ type: "text", text }] },
      });
    } catch {
      /* ignore */
    }
  };

  return {
    event: async ({ event }) => {
      if (event.type === "session.created") {
        const info = event.properties?.info ?? {};
        if (info.parentID) parents.set(info.id, info.parentID);
        const out = await send(info.parentID ? "SubagentStart" : "SessionStart", {
          session_id: info.id,
          parent_session_id: info.parentID,
          agent_name: info.parentID ? info.title || "subagent" : "opencode",
        });
        if (out.context) await inject(info.id, out.context);
      }

      // the model each session runs on, and the tokens of each finished reply
      if (event.type === "message.updated") {
        const info = event.properties?.info;
        if (info?.role === "assistant" && info.sessionID && info.modelID) models.set(info.sessionID, info.modelID);
        const tokens = info?.tokens;
        if (info?.role === "assistant" && info.time?.completed && tokens) {
          await sendTranscript({
            session_id: info.sessionID,
            parent_session_id: parents.get(info.sessionID),
            usage: [{
              id: info.id, model: info.modelID, ts: new Date(info.time.completed).toISOString(),
              input: tokens.input ?? 0, output: tokens.output ?? 0, reasoning: tokens.reasoning ?? 0,
              cache_read: tokens.cache?.read ?? 0, cache_write: tokens.cache?.write ?? 0,
            }],
          });
        }
      }

      // finished reasoning / text parts: what the agent thought and said
      if (event.type === "message.part.updated") {
        const part = event.properties?.part;
        if (part && (part.type === "reasoning" || part.type === "text") && part.time?.end && part.text) {
          await sendTranscript({
            session_id: part.sessionID,
            parent_session_id: parents.get(part.sessionID),
            transcript: [{
              kind: part.type === "reasoning" ? "thinking" : "text", text: part.text,
              ts: new Date(part.time.end).toISOString(), uuid: part.id,
            }],
          });
        }
      }

      if (event.type === "session.idle") {
        const sessionID = event.properties?.sessionID;
        const parentID = parents.get(sessionID);
        const out = await send(parentID ? "SubagentStop" : "Stop", {
          session_id: sessionID,
          parent_session_id: parentID,
          stop_hook_active: nudged.has(sessionID),
        });
        if (out.decision === "block" && out.reason) {
          nudged.add(sessionID);
          await client.session.prompt({
            path: { id: sessionID },
            body: { parts: [{ type: "text", text: out.reason }] },
          }).catch(() => {});
        }
      }
    },

    // Task paused or stopped: block every non-Lineo tool until the human decides.
    "tool.execute.before": async (input, output) => {
      if (input.tool.toLowerCase().includes("lineo")) return; // never held
      callArgs.set(input.callID, output.args ?? {});
      const out = await send("PreToolUse", {
        session_id: input.sessionID,
        parent_session_id: parents.get(input.sessionID),
        tool_name: input.tool,
        tool_input: slim(output.args),
      });
      if (out.decision === "block") throw new Error(out.reason);
    },

    "tool.execute.after": async (input, output) => {
      nudged.delete(input.sessionID);
      if (input.tool === "bash") await refreshBranch();
      const args = callArgs.get(input.callID) ?? {};
      callArgs.delete(input.callID);
      const out = await send("PostToolUse", {
        session_id: input.sessionID,
        parent_session_id: parents.get(input.sessionID),
        tool_name: input.tool,
        tool_input: slim(args),
      });
      if (out.context && typeof output.output === "string") {
        output.output += `\n\n${out.context}`;
      }
    },
  };
};
