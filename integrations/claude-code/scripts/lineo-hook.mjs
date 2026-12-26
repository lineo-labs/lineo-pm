#!/usr/bin/env node
// Forward a Claude Code hook event (JSON on stdin) to Lineo and print its answer.
//
// Besides the hook payload it sends:
//  - `workspace`: the git root folder name of the session's cwd;
//  - `branch`: the current git branch (or short commit when detached);
//  - `model`: the model of the latest assistant message in the transcript;
//  - `transcript`: what the agent wrote and reasoned since the last call, read incrementally
//    from `transcript_path` (or `agent_transcript_path` for a finished subagent),
//    each entry with its transcript `ts` and `uuid`;
//  - `usage`: the tokens of each reply read (input, output, cache read/write, reasoning), by message id.
// Only the fields Lineo uses leave this machine: never a tool's output, nor the content it writes.
// The transcript counts as read once Lineo has it; what is sent twice is stored once.
//
// Env: LINEO_URL (default http://localhost:8000), LINEO_TOKEN (if the server requires it).
// Never fails the agent: on any error it prints nothing and exits 0.
import { existsSync, mkdirSync, openSync, readFileSync, readSync, closeSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";

const event = process.argv[2] || "unknown";
const url = `${process.env.LINEO_URL || "http://localhost:8000"}/api/agent-hooks/claude/${event}`;
const TRANSCRIPT_EVENTS = new Set(["PostToolUse", "Stop", "SubagentStop", "UserPromptSubmit"]);
const MAX_BYTES = 512 * 1024;
// how long the agent may wait for Lineo: little around each tool, more where a missed answer costs more
const TIMEOUTS = { PreToolUse: 1500, PostToolUse: 2000 };
const DEFAULT_TIMEOUT = 5000;
const FIELDS = [
  "hook_event_name", "session_id", "agent_id", "agent_type", "agent_name", "parent_session_id", "cwd", "workspace", "branch",
  "model", "source", "prompt", "tool_name", "stop_hook_active", "transcript", "usage",
];
const INPUT_FIELDS = ["command", "file_path", "path", "pattern", "url", "description", "prompt"];

// What Lineo reads of a hook input: of a tool call, a line to show and the to-do list.
const slim = (payload) => {
  const out = {};
  for (const field of FIELDS) if (payload[field] !== undefined) out[field] = payload[field];
  const input = payload.tool_input;
  if (input && typeof input === "object") {
    out.tool_input = {};
    for (const field of INPUT_FIELDS) if (typeof input[field] === "string") out.tool_input[field] = input[field].slice(0, 300);
    if (Array.isArray(input.todos)) out.tool_input.todos = input.todos;
  }
  return out;
};

// POST with node:http(s), which loads faster than fetch: this runs around every tool.
const post = async (body, timeout) => {
  const { request } = await import(url.startsWith("https:") ? "node:https" : "node:http");
  return new Promise((resolve, reject) => {
    const headers = { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) };
    if (process.env.LINEO_TOKEN) headers.Authorization = `Bearer ${process.env.LINEO_TOKEN}`;
    const req = request(url, { method: "POST", headers }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    setTimeout(() => req.destroy(new Error("timeout")), timeout);
    req.on("error", reject);
    req.end(body);
  });
};

const readStdin = async () => {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
};

const findGitRoot = (dir) => {
  let current = dir;
  for (let i = 0; i < 40 && current; i++) {
    if (existsSync(join(current, ".git"))) return current;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return undefined;
};

// Current branch from .git/HEAD; `.git` may be a file pointing elsewhere (worktrees, submodules).
const gitBranch = (root) => {
  try {
    let gitDir = join(root, ".git");
    if (statSync(gitDir).isFile()) {
      const match = readFileSync(gitDir, "utf8").match(/gitdir:\s*(.+)/);
      if (!match) return undefined;
      gitDir = match[1].trim().startsWith("/") ? match[1].trim() : join(root, match[1].trim());
    }
    const head = readFileSync(join(gitDir, "HEAD"), "utf8").trim();
    const ref = head.match(/^ref:\s*refs\/heads\/(.+)$/);
    return ref ? ref[1] : head.slice(0, 12);
  } catch {
    return undefined;
  }
};

// Read new JSONL lines since the last offset stored for this transcript; `done` stores the new one.
const newTranscriptEntries = (path) => {
  if (!path || !existsSync(path)) return { entries: [] };
  const stateDir = join(tmpdir(), "lineo-hook");
  mkdirSync(stateDir, { recursive: true });
  const stateFile = join(stateDir, createHash("sha1").update(path).digest("hex"));
  const stored = () => {
    try {
      return Number(readFileSync(stateFile, "utf8")) || 0;
    } catch {
      return 0; // first read
    }
  };
  let offset = stored();
  const size = statSync(path).size;
  if (size < offset) offset = 0;
  if (size === offset) return { entries: [] };
  const start = Math.max(offset, size - MAX_BYTES);
  const buffer = Buffer.alloc(size - start);
  const fd = openSync(path, "r");
  readSync(fd, buffer, 0, buffer.length, start);
  closeSync(fd);
  const text = buffer.toString("utf8");
  const lastNewline = text.lastIndexOf("\n");
  if (lastNewline === -1) return { entries: [] };
  const read = start + buffer.lastIndexOf(10) + 1;
  // a hook that ran meanwhile may have gone further: never step back (unless the transcript was rewritten)
  const done = () => {
    const current = stored();
    if (current < read || current > size) writeFileSync(stateFile, String(read));
  };

  const entries = [];
  const usage = [];
  let model;
  for (const line of text.slice(0, lastNewline).split("\n")) {
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    const message = record?.message;
    if (record?.type !== "assistant" || !Array.isArray(message?.content)) continue;
    if (typeof message.model === "string" && !message.model.startsWith("<")) model = message.model;
    // tokens of this reply (repeated on each of its records: Lineo keeps one per message id)
    const u = message.usage;
    if (u && message.id) {
      usage.push({
        id: message.id, model: message.model, ts: record.timestamp,
        input: u.input_tokens ?? 0, output: u.output_tokens ?? 0,
        cache_read: u.cache_read_input_tokens ?? 0, cache_write: u.cache_creation_input_tokens ?? 0,
        reasoning: u.output_tokens_details?.thinking_tokens ?? 0,
      });
    }
    // when it was written and which transcript message it is: Lineo files it under the activity of that moment
    const meta = { ts: record.timestamp, uuid: record.uuid };
    for (const block of message.content) {
      if (block?.type === "thinking" && block.thinking) entries.push({ kind: "thinking", text: block.thinking, ...meta });
      else if (block?.type === "text" && block.text) entries.push({ kind: "text", text: block.text, ...meta });
    }
  }
  return { entries, model, usage, done };
};

try {
  const raw = await readStdin();
  const payload = raw ? JSON.parse(raw) : {};
  // Lineo's own tools are never held: nothing to ask
  if (event === "PreToolUse" && String(payload.tool_name || "").toLowerCase().includes("lineo")) process.exit(0);
  let transcriptDone;
  const cwd = payload.cwd || process.cwd();
  const root = findGitRoot(cwd);
  payload.workspace = basename(root || cwd);
  if (root) payload.branch = gitBranch(root);
  if (TRANSCRIPT_EVENTS.has(event)) {
    // inside a subagent, hooks carry the master transcript: only read the subagent's at its stop
    const path = event === "SubagentStop" ? payload.agent_transcript_path : payload.agent_id ? null : payload.transcript_path;
    try {
      const { entries, model, usage, done } = newTranscriptEntries(path);
      transcriptDone = done;
      if (entries.length) payload.transcript = entries;
      if (usage?.length) payload.usage = usage;
      if (model && !payload.model) payload.model = model;
    } catch {
      /* transcript unreadable: send the event anyway */
    }
  }
  const response = await post(JSON.stringify(slim(payload)), TIMEOUTS[event] ?? DEFAULT_TIMEOUT);
  // on a server error or no answer it is sent again next time; what Lineo refuses would be refused again
  if (response.status < 500) transcriptDone?.();
  if (response.status === 200 && response.text && response.text !== "{}") process.stdout.write(response.text);
} catch {
  /* Lineo unreachable or bad input: never block the agent */
}
process.exit(0);
