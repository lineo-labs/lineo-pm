import type { TaskCard, TaskStatus, Thread } from "../../lib/types";

/** A card on the board: a thread with its tasks, or a task that is on no thread. */
export type BoardItem = { key: string; column: TaskStatus; updatedAt: Date } & (
  | { kind: "thread"; thread: Thread; tasks: TaskCard[] }
  | { kind: "task"; task: TaskCard }
);

const isRunning = (t: TaskCard) => t.status === "in_progress" || t.status === "paused";

/** Tasks someone is on (or that wait for you to resume them), running ones first. */
export const currentTasks = (tasks: TaskCard[]) =>
  tasks.filter(isRunning).sort((a, b) => Number(a.status === "paused") - Number(b.status === "paused"));

/** Where a thread stands, from its own status and its tasks: nobody has to move its card. */
export const threadColumn = (thread: Thread, tasks: TaskCard[]): TaskStatus => {
  const has = (status: TaskStatus) => tasks.some((t) => t.status === status);
  if (thread.status === "paused") return "paused";
  // work in flight shows as such even on a closed thread: the board never hides a working agent
  if (has("in_progress")) return "in_progress";
  if (has("paused")) return "paused";
  if (thread.status === "done") return "done";
  if (thread.status === "dropped") return "cancelled";
  return has("done") ? "in_progress" : "todo";
};

const branchesOf = (tasks: TaskCard[]) => tasks.flatMap((t) => t.labels.filter((l) => l.key === "branch").map((l) => l.value));

/** Branches of a card, each once. */
export const itemBranches = (item: BoardItem) => [...new Set(branchesOf(item.kind === "thread" ? item.tasks : [item.task]))];

/** The cards of a workspace (or of all of them), last touched first. */
export const boardItems = (tasks: TaskCard[], threads: Thread[], workspace?: string): BoardItem[] => {
  const known = new Set(threads.map((t) => t.id));
  const byThread = new Map<number, TaskCard[]>();
  const items: BoardItem[] = [];
  for (const task of tasks) {
    // a thread not loaded yet: show the task on its own rather than losing it
    if (task.threadId && known.has(task.threadId)) byThread.set(task.threadId, [...(byThread.get(task.threadId) ?? []), task]);
    else if (!workspace || task.workspace === workspace)
      items.push({ kind: "task", key: `t${task.id}`, column: task.status, updatedAt: task.updatedAt, task });
  }
  for (const thread of threads) {
    const own = (byThread.get(thread.id) ?? []).sort((a, b) => a.threadOrder - b.threadOrder || a.id - b.id);
    if (workspace && thread.workspace !== workspace && !own.some((t) => t.workspace === workspace)) continue;
    const updatedAt = new Date(Math.max(thread.updatedAt.getTime(), ...own.map((t) => t.updatedAt.getTime())));
    items.push({ kind: "thread", key: `th${thread.id}`, column: threadColumn(thread, own), updatedAt, thread, tasks: own });
  }
  return items.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
};

/** Whether a task on no thread can go on this one: same workspace, and no open work on a closed thread. */
export const canJoin = (task: TaskCard, thread: Thread) =>
  (!thread.workspace || thread.workspace === task.workspace) &&
  (thread.status === "active" || thread.status === "paused" || (thread.status === "done" && task.status === "done"));
