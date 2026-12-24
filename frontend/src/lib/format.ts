import type { ActivityStatus, Agent, TaskStatus } from "./types";

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  paused: "Paused",
  done: "Done",
  cancelled: "Stopped",
};

export const STATUS_LABEL: Record<ActivityStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
};

export const STATUS_TEXT: Record<ActivityStatus, string> = {
  todo: "text-st-todo",
  in_progress: "text-st-progress",
  blocked: "text-st-blocked",
  done: "text-st-done",
};

export const isTyping = (event: KeyboardEvent) => {
  const target = event.target as HTMLElement | null;
  return (
    !!target &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
};

export const timeAgo = (date: Date, now: number = Date.now()) => {
  const seconds = Math.max(0, Math.round((now - date.getTime()) / 1000));
  if (seconds < 5) return "now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
};

export const clockTime = (date: Date) =>
  date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export const duration = (from: Date, to: Date) => {
  const minutes = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60000));
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

/** An agent that has been silent for a while is shown as stale even if "active". */
export const isLive = (agent: Agent, now: number = Date.now()) =>
  agent.status === "active" && now - agent.lastSeen.getTime() < 5 * 60 * 1000;

/** Depth-first order of the agent tree: masters followed by their subagents. */
export const agentTree = (agents: Agent[]): { agent: Agent; depth: number }[] => {
  const ids = new Set(agents.map((a) => a.id));
  const children = new Map<number | undefined, Agent[]>();
  for (const agent of agents) {
    const parent = agent.parentAgentId && ids.has(agent.parentAgentId) ? agent.parentAgentId : undefined;
    children.set(parent, [...(children.get(parent) ?? []), agent]);
  }
  const out: { agent: Agent; depth: number }[] = [];
  const walk = (parent: number | undefined, depth: number) => {
    for (const agent of children.get(parent) ?? []) {
      out.push({ agent, depth });
      walk(agent.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return out;
};

export const agentNames = (agents: Agent[]) => new Map(agents.map((a) => [a.id, a.name]));

/** 45 → "<1m", 2700 → "45m", 7500 → "2h 05m", 93600 → "1d 2h". */
export const formatSeconds = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
};

/** 950 · 12.4k · 3.1M */
export const formatTokens = (n: number) =>
  n < 1000 ? String(n) : n < 1_000_000 ? `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k` : `${(n / 1_000_000).toFixed(1)}M`;

