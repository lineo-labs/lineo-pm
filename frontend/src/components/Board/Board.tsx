import { useEffect, useMemo, useState } from "react";

import { createTask, taskAction } from "../../lib/api";
import { clockTime, isTyping } from "../../lib/format";
import type { BoardLive } from "../../lib/useLive";
import type { Label, TaskCard, TaskStatus } from "../../lib/types";
import { Avatar } from "../ui/Avatar";
import { Icon } from "../ui/Icon";
import { Menu, MenuItem } from "../ui/Menu";
import { Modal } from "../ui/Modal";
import { TaskStatusIcon } from "../ui/StatusIcon";
import { useToast } from "../ui/Toast";
import { NewTaskForm } from "./NewTaskForm";
import { TaskCardView } from "./TaskCardView";

interface BoardProps {
  live: BoardLive;
  now: number;
  workspace?: string;
  onOpenTask: (id: number) => void;
  onOpenThread: (id: number) => void;
  onConnect: () => void;
}

const COLUMNS: { status: TaskStatus; label: string; hint: string }[] = [
  { status: "todo", label: "To do", hint: "Written by you, waiting for an agent" },
  { status: "in_progress", label: "In progress", hint: "Agents are on it" },
  { status: "paused", label: "Paused", hint: "Agents wait until you resume" },
  { status: "done", label: "Done", hint: "Finished by the agents" },
];

const BRANCH_KEY = "lineo.branch";
const THREAD_KEY = "lineo.thread";

const FEED_TYPES = new Set(["task_created", "task_joined", "task_status", "approval_request", "approval", "message", "note", "plan_edit"]);

export const Board = ({ live, now, workspace, onOpenTask, onOpenThread, onConnect }: BoardProps) => {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [showStopped, setShowStopped] = useState(false);
  const [branch, setBranchState] = useState<string | undefined>(() => {
    try {
      return window.localStorage.getItem(BRANCH_KEY) || undefined;
    } catch {
      return undefined;
    }
  });
  const setBranch = (value?: string) => {
    setBranchState(value);
    try {
      if (value) window.localStorage.setItem(BRANCH_KEY, value);
      else window.localStorage.removeItem(BRANCH_KEY);
    } catch {
      /* storage unavailable */
    }
  };
  const [threadId, setThreadState] = useState<number | undefined>(() => {
    try {
      return Number(window.localStorage.getItem(THREAD_KEY)) || undefined;
    } catch {
      return undefined;
    }
  });
  const setThread = (value?: number) => {
    setThreadState(value);
    try {
      if (value) window.localStorage.setItem(THREAD_KEY, String(value));
      else window.localStorage.removeItem(THREAD_KEY);
    } catch {
      /* storage unavailable */
    }
  };
  const agentsById = useMemo(() => new Map(live.agents.map((a) => [a.id, a])), [live.agents]);
  const tasksById = useMemo(() => new Map(live.tasks.map((t) => [t.id, t])), [live.tasks]);

  const inWorkspace = live.tasks.filter((t) => !workspace || t.workspace === workspace);
  const branchCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of inWorkspace) for (const l of t.labels) if (l.key === "branch") counts.set(l.value, (counts.get(l.value) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [inWorkspace]);
  const threadCounts = useMemo(() => {
    const counts = new Map<number, { title: string; count: number }>();
    for (const t of inWorkspace)
      if (t.threadId) counts.set(t.threadId, { title: t.threadTitle ?? `#${t.threadId}`, count: (counts.get(t.threadId)?.count ?? 0) + 1 });
    return [...counts.entries()].sort((a, b) => b[1].count - a[1].count || a[1].title.localeCompare(b[1].title));
  }, [inWorkspace]);
  // a task nobody worked on yet has no branch: it belongs to every branch, so a branch filter keeps it
  const onBranch = (t: TaskCard) =>
    !branch || t.labels.some((l) => l.key === "branch" && l.value === branch) || !t.labels.some((l) => l.key === "branch");
  const tasks = inWorkspace.filter(onBranch).filter((t) => !threadId || t.threadId === threadId);
  const hidden = inWorkspace.filter((t) => t.status !== "cancelled").length - tasks.filter((t) => t.status !== "cancelled").length;
  const threadName = threadId ? threadCounts.find(([id]) => id === threadId)?.[1].title ?? `Thread #${threadId}` : undefined;
  const onLabel = async (label: Label) => {
    if (label.key === "branch") setBranch(branch === label.value ? undefined : label.value);
    if (label.key === "session") {
      try {
        await navigator.clipboard.writeText(label.value);
        toast(`Session id copied: ${label.value}`, "success");
      } catch {
        toast(label.value, "info");
      }
    }
  };
  const stopped = tasks.filter((t) => t.status === "cancelled");
  const columns = COLUMNS.filter((c) => c.status !== "paused" || tasks.some((t) => t.status === "paused"));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isTyping(e) && !e.metaKey && !e.ctrlKey && e.key === "c") {
        e.preventDefault();
        setCreating(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const act = async (task: TaskCard, action: "pause" | "resume" | "cancel" | "reopen") => {
    try {
      await taskAction(task.id, action);
      await live.refresh();
      toast(
        { pause: "Paused — agents will wait", resume: "Resumed", cancel: "Stopped — agents will stop", reopen: "Reopened" }[action],
        "success",
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "API error", "error");
    }
  };

  const feed = live.events
    .filter((e) => FEED_TYPES.has(e.type) && (!workspace || (e.taskId && tasksById.get(e.taskId)?.workspace === workspace)))
    .slice(0, 60);

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-line/[0.06] px-6 py-4">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
              {workspace ? (
                <>
                  <Icon name="folder" size={15} className="text-fg-subtle" />
                  {workspace}
                </>
              ) : (
                "Board"
              )}
            </h1>
            <p className="mt-0.5 text-xs text-fg-subtle">
              Everything your agents are doing. Pause, stop or add work at any time.
            </p>
          </div>
          <span
            className={`ml-2 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-2xs font-medium ${
              live.connected ? "border-st-done/25 bg-st-done/[0.08] text-st-done" : "border-line/10 text-fg-subtle"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${live.connected ? "animate-breathe bg-st-done" : "bg-fg-faint"}`} />
            {live.connected ? "Live" : "Offline"}
          </span>
          <div className="ml-auto flex items-center gap-2">
            {(threadCounts.length > 0 || threadId) && (
              <Menu
                align="right"
                trigger={({ toggle }) => (
                  <button
                    type="button"
                    onClick={toggle}
                    className={`btn h-8 border text-xs ${
                      threadId ? "border-accent/40 bg-accent/10 text-accent-fg" : "border-line/10 bg-surface-2 text-fg-muted hover:bg-surface-3"
                    }`}
                  >
                    <Icon name="thread" size={13} />
                    <span className="max-w-[160px] truncate">{threadName ?? "All threads"}</span>
                    <Icon name="chevronDown" size={12} />
                  </button>
                )}
              >
                {(close) => (
                  <>
                    <MenuItem
                      active={!threadId}
                      onSelect={() => {
                        setThread(undefined);
                        close();
                      }}
                    >
                      All threads
                    </MenuItem>
                    {threadCounts.map(([id, { title, count }]) => (
                      <MenuItem
                        key={id}
                        active={threadId === id}
                        onSelect={() => {
                          setThread(id);
                          close();
                        }}
                      >
                        <Icon name="thread" size={13} />
                        <span className="min-w-0 flex-1 truncate">{title}</span>
                        <span className="text-2xs tabular-nums text-fg-faint">{count}</span>
                      </MenuItem>
                    ))}
                    {threadId && (
                      <MenuItem
                        onSelect={() => {
                          close();
                          onOpenThread(threadId);
                        }}
                      >
                        <span className="flex items-center gap-2 text-accent-fg">
                          <Icon name="chevronRight" size={13} /> Open this thread
                        </span>
                      </MenuItem>
                    )}
                  </>
                )}
              </Menu>
            )}
            {(branchCounts.length > 0 || branch) && (
              <Menu
                align="right"
                trigger={({ toggle }) => (
                  <button
                    type="button"
                    onClick={toggle}
                    className={`btn h-8 border text-xs ${
                      branch ? "border-st-progress/40 bg-st-progress/10 text-st-progress" : "border-line/10 bg-surface-2 text-fg-muted hover:bg-surface-3"
                    }`}
                  >
                    <Icon name="branch" size={13} />
                    <span className="max-w-[160px] truncate">{branch ?? "All branches"}</span>
                    <Icon name="chevronDown" size={12} />
                  </button>
                )}
              >
                {(close) => (
                  <>
                    <MenuItem
                      active={!branch}
                      onSelect={() => {
                        setBranch(undefined);
                        close();
                      }}
                    >
                      All branches
                    </MenuItem>
                    {branchCounts.map(([value, count]) => (
                      <MenuItem
                        key={value}
                        active={branch === value}
                        onSelect={() => {
                          setBranch(value);
                          close();
                        }}
                      >
                        <Icon name="branch" size={13} />
                        <span className="min-w-0 flex-1 truncate">{value}</span>
                        <span className="text-2xs tabular-nums text-fg-faint">{count}</span>
                      </MenuItem>
                    ))}
                  </>
                )}
              </Menu>
            )}
            {stopped.length > 0 && (
              <button type="button" className="btn-ghost h-8 text-xs" onClick={() => setShowStopped((v) => !v)}>
                {showStopped ? "Hide" : "Show"} stopped ({stopped.length})
              </button>
            )}
            <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
              <Icon name="plus" size={14} />
              New task
              <span className="kbd ml-1 border-white/20 bg-white/10 text-white/70">C</span>
            </button>
          </div>
        </header>
        {hidden > 0 && (
          <div className="flex items-center gap-2 border-b border-line/[0.06] bg-line/[0.02] px-6 py-1.5 text-xs text-fg-subtle">
            <Icon name="alert" size={12} />
            {hidden} task{hidden === 1 ? "" : "s"} hidden by the {[branch && `branch “${branch}”`, threadId && `thread “${threadName}”`].filter(Boolean).join(" and ")} filter
            <button
              type="button"
              className="ml-1 text-accent-fg hover:underline"
              onClick={() => {
                setBranch(undefined);
                setThread(undefined);
              }}
            >
              Show all
            </button>
          </div>
        )}

        {live.loading ? (
          <div className="grid flex-1 grid-cols-3 gap-4 p-6">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex flex-col gap-3">
                <div className="skeleton h-4 w-24" />
                <div className="skeleton h-28" />
                <div className="skeleton h-28" />
              </div>
            ))}
          </div>
        ) : tasks.length === 0 && branch ? (
          <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-fg-subtle">
            <div>
              No tasks on branch <span className="font-mono text-fg-muted">{branch}</span>.
              <button type="button" className="btn-ghost ml-2 h-7 text-xs" onClick={() => setBranch(undefined)}>
                Show all branches
              </button>
            </div>
          </div>
        ) : tasks.length === 0 ? (
          <div className="flex flex-1 items-center justify-center p-8 text-center">
            <div className="max-w-sm">
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-accent/10 text-accent-fg">
                <Icon name="layers" size={20} />
              </div>
              <p className="text-sm font-medium">The board is empty</p>
              <p className="mt-1 text-sm text-fg-subtle">
                Connect an agent and give it some work — its task shows up here by itself. Or write a task for the agents.
              </p>
              <div className="mt-4 flex justify-center gap-2">
                <button type="button" className="btn-secondary" onClick={onConnect}>
                  <Icon name="plug" size={14} />
                  Connect agents
                </button>
                <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
                  <Icon name="plus" size={14} />
                  New task
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="scroll-thin min-h-0 flex-1 overflow-auto">
            <div
              className="grid min-w-[760px] gap-4 p-5"
              style={{ gridTemplateColumns: `repeat(${columns.length + (showStopped ? 1 : 0)}, minmax(240px, 1fr))` }}
            >
              {[...columns, ...(showStopped ? [{ status: "cancelled" as TaskStatus, label: "Stopped", hint: "Stopped by you" }] : [])].map(
                (column) => {
                  const items = tasks
                    .filter((t) => t.status === column.status)
                    .sort((a, b) => b.waitingApproval - a.waitingApproval || b.updatedAt.getTime() - a.updatedAt.getTime());
                  return (
                    <section key={column.status} aria-label={column.label} className="flex min-w-0 flex-col gap-2.5">
                      <div className="flex items-center gap-2 px-1" title={column.hint}>
                        <TaskStatusIcon status={column.status} size={14} />
                        <h2 className="text-xs font-semibold text-fg-muted">{column.label}</h2>
                        <span className="text-2xs tabular-nums text-fg-faint">{items.length}</span>
                      </div>
                      {items.map((task) => (
                        <TaskCardView
                          key={task.id}
                          task={task}
                          agents={agentsById}
                          now={now}
                          onOpen={() => onOpenTask(task.id)}
                          onAction={(action) => act(task, action)}
                          onLabel={onLabel}
                          onThread={(id) => setThread(threadId === id ? undefined : id)}
                        />
                      ))}
                      {items.length === 0 && (
                        <div className="rounded-xl border border-dashed border-line/[0.08] px-3 py-6 text-center text-xs text-fg-faint">
                          {column.hint}
                        </div>
                      )}
                    </section>
                  );
                },
              )}
            </div>
          </div>
        )}
      </div>

      <aside aria-label="Live feed" className="hidden w-[320px] shrink-0 flex-col border-l border-line/[0.06] xl:flex">
        <div className="flex h-[69px] items-center border-b border-line/[0.06] px-4">
          <h2 className="panel-title">Live</h2>
        </div>
        <ol className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {feed.length === 0 && <li className="mt-8 text-center text-xs text-fg-faint">Agent activity streams in here.</li>}
          {feed.map((e) => {
            const agent = e.agentId ? agentsById.get(e.agentId) : undefined;
            const task = e.taskId ? tasksById.get(e.taskId) : undefined;
            const summary = agent && e.summary.startsWith(agent.name) ? e.summary.slice(agent.name.length).replace(/^ · /, " ") : e.summary.replace(/^human /, " ");
            return (
              <li key={e.id}>
                <button
                  type="button"
                  disabled={!task}
                  onClick={() => task && onOpenTask(task.id)}
                  className="flex w-full animate-fade-in items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-line/[0.03]"
                >
                  {agent ? <Avatar agent={agent} size={20} /> : <Avatar human size={20} />}
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs leading-5 text-fg-muted">
                      <span className="font-medium text-fg">{agent?.name ?? "You"}</span>
                      {summary}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-2xs text-fg-faint">
                      {task && <span className="truncate text-fg-subtle">{task.title}</span>}
                      <span className="shrink-0">· {clockTime(e.ts)}</span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </aside>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="New task"
        description="Agents see it on the board and pick it up. You can edit it while they work."
        width={560}
      >
        <NewTaskForm
          workspaces={live.workspaces}
          defaultWorkspace={workspace}
          onCancel={() => setCreating(false)}
          onSubmit={async (payload) => {
            try {
              const task = await createTask(payload);
              setCreating(false);
              await live.refresh();
              toast("Task created — agents will see it on the board", "success");
              onOpenTask(task.id);
            } catch (err) {
              toast(err instanceof Error ? err.message : "API error", "error");
            }
          }}
        />
      </Modal>
    </div>
  );
};
