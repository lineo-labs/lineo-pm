import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

import { fetchTaskEvents } from "../../lib/api";
import { STATUS_LABEL, STATUS_TEXT, clockTime, duration } from "../../lib/format";
import type { Activity, Agent, AgentEvent } from "../../lib/types";
import { Avatar } from "../ui/Avatar";
import { Icon, type IconName } from "../ui/Icon";
import { StatusIcon } from "../ui/StatusIcon";

interface ActivityDrawerProps {
  taskId: number;
  activity: Activity;
  index: number;
  agents: Agent[];
  liveEvents: AgentEvent[]; // newest first, whole task
  now: number;
  onClose: () => void;
}

/** Everything the agents did on one activity: reasoning, what they said, tools, notes. */
export const ActivityDrawer = ({ taskId, activity, index, agents, liveEvents, now, onClose }: ActivityDrawerProps) => {
  const [history, setHistory] = useState<AgentEvent[] | null>(null);
  const [onlyAgent, setOnlyAgent] = useState<number | undefined>();
  const [hideTools, setHideTools] = useState(false);
  const byId = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);

  useEffect(() => {
    let active = true;
    setHistory(null);
    fetchTaskEvents(taskId, activity.id)
      .then((events) => active && setHistory(events))
      .catch(() => active && setHistory([]));
    return () => {
      active = false;
    };
  }, [taskId, activity.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const events = useMemo(() => {
    const merged = new Map<number, AgentEvent>();
    for (const e of history ?? []) merged.set(e.id, e);
    for (const e of liveEvents) if (e.activityId === activity.id) merged.set(e.id, e);
    return [...merged.values()].sort((a, b) => a.id - b.id);
  }, [history, liveEvents, activity.id]);

  const participants = [...new Set(events.map((e) => e.agentId).filter((id): id is number => id != null))]
    .map((id) => byId.get(id))
    .filter((a): a is Agent => !!a);
  const visible = events.filter(
    (e) => (onlyAgent == null || e.agentId === onlyAgent) && !(hideTools && e.type === "tool_call"),
  );
  const owner = activity.assigneeAgentId ? byId.get(activity.assigneeAgentId) : undefined;

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 animate-fade-in bg-black/40" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={activity.title}
        className="relative flex h-full w-full max-w-[640px] animate-[fade-in_220ms_cubic-bezier(.2,.8,.2,1)] flex-col border-l border-line/10 bg-surface shadow-pop"
      >
        <header className="border-b border-line/[0.06] px-5 pb-4 pt-4">
          <div className="flex items-center gap-2 text-xs text-fg-subtle">
            <StatusIcon status={activity.status} held={activity.approvalStatus === "pending"} size={14} />
            <span className={STATUS_TEXT[activity.status]}>{STATUS_LABEL[activity.status]}</span>
            <span className="text-fg-faint">· Activity {String(index).padStart(2, "0")}</span>
            {activity.checkpoint && (
              <span className="inline-flex items-center gap-1 text-st-hold">
                <Icon name="flag" size={11} /> Checkpoint
              </span>
            )}
            <button type="button" className="btn-icon ml-auto" onClick={onClose} aria-label="Close">
              <Icon name="x" />
            </button>
          </div>
          <h2 className="mt-1.5 text-[17px] font-semibold leading-6 tracking-tight">{activity.title}</h2>
          {activity.description && <p className="mt-1 whitespace-pre-wrap text-sm text-fg-muted">{activity.description}</p>}
          {owner && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-fg-muted">
              <Avatar agent={owner} size={16} />
              {owner.name}
              {activity.actualStart && (
                <span className="text-fg-subtle">· {duration(activity.actualStart, activity.actualEnd ?? new Date(now))}</span>
              )}
            </p>
          )}
          {activity.result && (
            <div className="mt-3 rounded-lg border border-st-done/15 bg-st-done/[0.05] px-3 py-2 text-sm text-fg-muted">
              <span className="mb-0.5 block text-2xs font-semibold uppercase tracking-wider text-st-done/80">Result</span>
              <span className="whitespace-pre-wrap">{activity.result}</span>
            </div>
          )}
        </header>

        <div className="flex flex-wrap items-center gap-1.5 border-b border-line/[0.06] px-5 py-2">
          <button
            type="button"
            onClick={() => setOnlyAgent(undefined)}
            className={`rounded-md px-2 py-0.5 text-xs ${onlyAgent == null ? "bg-line/[0.08] text-fg" : "text-fg-subtle hover:text-fg-muted"}`}
          >
            Everyone
          </button>
          {participants.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setOnlyAgent(a.id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs ${
                onlyAgent === a.id ? "bg-line/[0.08] text-fg" : "text-fg-subtle hover:text-fg-muted"
              }`}
            >
              <Avatar agent={a} size={14} />
              {a.name}
            </button>
          ))}
          <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs text-fg-subtle">
            <input type="checkbox" checked={hideTools} onChange={(e) => setHideTools(e.target.checked)} className="accent-[rgb(var(--accent))]" />
            Hide tool calls
          </label>
        </div>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {history === null ? (
            <div className="flex flex-col gap-3">
              <div className="skeleton h-4 w-40" />
              <div className="skeleton h-16" />
              <div className="skeleton h-4 w-56" />
            </div>
          ) : visible.length === 0 ? (
            <div className="mt-12 text-center text-sm text-fg-subtle">
              <Icon name="activity" size={18} className="mx-auto mb-2 text-fg-faint" />
              Nothing recorded on this activity yet.
              <p className="mt-1 text-xs text-fg-faint">Reasoning appears when agents use the Lineo hook script.</p>
            </div>
          ) : (
            <ol className="flex flex-col">
              {visible.map((e, i) => {
                const prev = visible[i - 1];
                const agent = e.agentId ? byId.get(e.agentId) : undefined;
                const newAuthor = !prev || prev.agentId !== e.agentId;
                return (
                  <li key={e.id} className={newAuthor && i > 0 ? "mt-5" : "mt-2 first:mt-0"}>
                    {newAuthor && (
                      <div className="mb-2 flex items-center gap-2">
                        {agent ? <Avatar agent={agent} size={20} /> : <Avatar human size={20} />}
                        <span className="text-sm font-medium">{agent?.name ?? "You"}</span>
                        {agent?.parentAgentId && <span className="rounded bg-line/[0.06] px-1 text-2xs text-fg-subtle">subagent</span>}
                        <span className="text-2xs text-fg-faint">{clockTime(e.ts)}</span>
                      </div>
                    )}
                    <div className="pl-7">
                      <EventBlock event={e} agentName={agent?.name} />
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
};

const SYSTEM_ICON: Record<string, IconName> = {
  task_status: "check",
  plan_edit: "pencil",
  approval_request: "flag",
  approval: "flag",
  todos: "list",
  tool_denied: "stop",
  message: "message",
};

const EventBlock = ({ event, agentName }: { event: AgentEvent; agentName?: string }) => {
  const [expanded, setExpanded] = useState(false);
  const text = String(event.payload.text ?? "");

  if (event.type === "thinking") {
    const long = text.length > 280;
    return (
      <div className="rounded-lg border border-line/[0.06] bg-line/[0.02] px-3 py-2">
        <div className="mb-1 flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wider text-fg-subtle">
          <Icon name="brain" size={11} /> Reasoning
        </div>
        <p className={`whitespace-pre-wrap text-[13px] italic leading-relaxed text-fg-muted ${!expanded && long ? "line-clamp-4" : ""}`}>{text}</p>
        {long && (
          <button type="button" onClick={() => setExpanded((v) => !v)} className="mt-1 text-2xs text-accent-fg hover:underline">
            {expanded ? "Show less" : "Show more"}
          </button>
        )}
      </div>
    );
  }
  if (event.type === "said") {
    return <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg">{text}</p>;
  }
  if (event.type === "tool_call") {
    const summary = agentName && event.summary.startsWith(`${agentName} · `) ? event.summary.slice(agentName.length + 3) : event.summary;
    return (
      <p className="flex items-start gap-2 font-mono text-2xs leading-5 text-fg-subtle">
        <Icon name="terminal" size={11} className="mt-1 shrink-0 text-fg-faint" />
        <span className="break-all">{summary}</span>
      </p>
    );
  }
  if (event.type === "note") {
    return (
      <div className="flex items-start gap-2 rounded-lg border-l-2 border-accent/50 bg-accent/[0.05] px-3 py-1.5 text-sm text-fg-muted">
        <Icon name="note" size={13} className="mt-0.5 shrink-0 text-accent-fg" />
        <span className="whitespace-pre-wrap">{String(event.payload.note ?? event.summary)}</span>
      </div>
    );
  }
  return (
    <p className="flex items-center gap-2 text-xs text-fg-subtle">
      <Icon name={SYSTEM_ICON[event.type] ?? "sparkle"} size={12} className="shrink-0 text-fg-faint" />
      {event.summary}
    </p>
  );
};
