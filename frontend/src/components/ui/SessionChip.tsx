import { clockTime } from "../../lib/format";
import type { WorkSession } from "../../lib/types";
import { Icon } from "./Icon";
import { useToast } from "./Toast";

/** A session that took part; click copies the command that resumes it (Claude Code) or its id. */
export const SessionChip = ({ session }: { session: WorkSession }) => {
  const toast = useToast();
  const resumable = session.client === "claude";
  const text = resumable ? `claude --resume ${session.session}` : session.session;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${resumable ? "Resume command" : "Session id"} copied: ${text}`, "success");
    } catch {
      toast(text, "info");
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      title={`${session.startedIt ? "Started" : "Continued"} in session ${session.session}${session.client ? ` (${session.client})` : ""} · ${
        session.messages
      } message${session.messages === 1 ? "" : "s"}, ${clockTime(session.first)}–${clockTime(session.last)} — click to copy ${
        resumable ? "the resume command" : "the id"
      }`}
      className="inline-flex items-center gap-1.5 rounded-md border border-line/10 bg-surface-2 px-1.5 py-0.5 text-2xs text-fg-subtle transition-colors hover:border-line/20 hover:text-fg"
    >
      <Icon name="terminal" size={11} />
      <span className="text-fg-faint">{session.startedIt ? "started in" : "continued in"}</span>
      <span className="font-mono">{session.session.slice(0, 8)}</span>
      {session.messages > 0 && <span className="tabular-nums text-fg-faint">· {session.messages}</span>}
    </button>
  );
};

/** The sessions behind a task or a brainstorm: the one that started it, then those that continued it. */
export const SessionChips = ({ sessions, className = "" }: { sessions: WorkSession[]; className?: string }) =>
  sessions.length ? (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {sessions.map((s) => (
        <SessionChip key={s.session} session={s} />
      ))}
    </div>
  ) : null;
