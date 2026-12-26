import { useEffect, useMemo, useState } from "react";

import { addThreadTask, createTask, createThread, removeThreadTask, taskAction, updateThread } from "../../lib/api";
import { clockTime, isTyping } from "../../lib/format";
import type { BoardLive } from "../../lib/useLive";
import type { Label, TaskCard, TaskStatus, Thread } from "../../lib/types";
import { ThreadPicker } from "../Threads/ThreadPicker";
import { Avatar } from "../ui/Avatar";
import { Icon } from "../ui/Icon";
import { Menu, MenuItem } from "../ui/Menu";
import { Modal } from "../ui/Modal";
import { TaskStatusIcon } from "../ui/StatusIcon";
import { useToast } from "../ui/Toast";
import { NewTaskForm } from "./NewTaskForm";
import { NewThreadForm } from "./NewThreadForm";
import { boardItems, canJoin, itemBranches } from "./items";
import type { TaskAction } from "./TaskActions";
import { TaskCardView } from "./TaskCardView";
import { ThreadCardView } from "./ThreadCardView";

interface BoardProps {
  live: BoardLive;
  now: number;
  workspace?: string;
  onOpenTask: (id: number) => void;
  onOpenThread: (id: number) => void;
  onConnect: () => void;
}

const COLUMNS: { status: TaskStatus; label: string; hint: string }[] = [
  { status: "todo", label: "To do", hint: "Waiting for an agent" },
  { status: "in_progress", label: "In progress", hint: "Agents are on it" },
  { status: "paused", label: "Paused", hint: "Agents wait until you resume" },
  { status: "done", label: "Done", hint: "Finished by the agents" },
];

const BRANCH_KEY = "lineo.branch";

const FEED_TYPES = new Set(["task_created", "task_joined", "task_status", "message", "note", "plan_edit"]);

export const Board = ({ live, now, workspace, onOpenTask, onOpenThread, onConnect }: BoardProps) => {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [creatingThread, setCreatingThread] = useState(false);
  const [draggedId, setDraggedId] = useState<number>();
  const [filing, setFiling] = useState<TaskCard>();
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
  const agentsById = useMemo(() => new Map(live.agents.map((a) => [a.id, a])), [live.agents]);
  const tasksById = useMemo(() => new Map(live.tasks.map((t) => [t.id, t])), [live.tasks]);

  const all = useMemo(() => boardItems(live.tasks, live.threads, workspace), [live.tasks, live.threads, workspace]);
  const branchCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of all) for (const value of itemBranches(item)) counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [all]);
  // work nobody started yet has no branch: it belongs to every branch, so a branch filter keeps it
  const items = all.filter((item) => {
    const branches = itemBranches(item);
    return !branch || !branches.length || branches.includes(branch);
  });
  const hidden = all.filter((i) => i.column !== "cancelled").length - items.filter((i) => i.column !== "cancelled").length;
  // looked up on every render: if the task moved meanwhile (an agent filed it), the drag is over
  const dragged = all.flatMap((i) => (i.kind === "task" && i.task.id === draggedId ? [i.task] : []))[0];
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
  const stopped = items.filter((i) => i.column === "cancelled");
  const columns = COLUMNS.filter((c) => c.status !== "paused" || items.some((i) => i.column === "paused"));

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

  const act = async (task: TaskCard, action: TaskAction) => {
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

  const file = async (task: TaskCard, thread: Thread) => {
    setDraggedId(undefined);
    setFiling(undefined);
    try {
      await addThreadTask(thread.id, task.id);
      await live.refresh();
      toast(`“${task.title}” is on “${thread.title}”`, "success", {
        label: "Undo",
        run: async () => {
          try {
            await removeThreadTask(thread.id, task.id);
            await live.refresh();
          } catch (err) {
            toast(err instanceof Error ? err.message : "API error", "error");
          }
        },
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : "API error", "error");
    }
  };

  const closeThread = async (thread: Thread) => {
    try {
      await updateThread(thread.id, { status: "done" });
      await live.refresh();
      toast(`“${thread.title}” done`, "success");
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
            <button type="button" className="btn-secondary" onClick={() => setCreatingThread(true)}>
              <Icon name="thread" size={14} />
              New thread
            </button>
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
            {hidden} card{hidden === 1 ? "" : "s"} hidden by the branch “{branch}” filter
            <button
              type="button"
              className="ml-1 text-accent-fg hover:underline"
              onClick={() => setBranch(undefined)}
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
        ) : items.length === 0 && branch ? (
          <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-fg-subtle">
            <div>
              Nothing on branch <span className="font-mono text-fg-muted">{branch}</span>.
              <button type="button" className="btn-ghost ml-2 h-7 text-xs" onClick={() => setBranch(undefined)}>
                Show all branches
              </button>
            </div>
          </div>
        ) : items.length === 0 ? (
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
                  const cards = items.filter((i) => i.column === column.status);
                  return (
                    <section key={column.status} aria-label={column.label} className="flex min-w-0 flex-col gap-2.5">
                      <div className="flex items-center gap-2 px-1" title={column.hint}>
                        <TaskStatusIcon status={column.status} size={14} />
                        <h2 className="text-xs font-semibold text-fg-muted">{column.label}</h2>
                        <span className="text-2xs tabular-nums text-fg-faint">{cards.length}</span>
                      </div>
                      {cards.map((item) =>
                        item.kind === "thread" ? (
                          <ThreadCardView
                            key={item.key}
                            thread={item.thread}
                            tasks={item.tasks}
                            updatedAt={item.updatedAt}
                            agents={agentsById}
                            now={now}
                            onOpen={() => onOpenThread(item.thread.id)}
                            onOpenTask={onOpenTask}
                            onAction={act}
                            onClose={() => closeThread(item.thread)}
                            drop={dragged && (canJoin(dragged, item.thread) ? "accept" : "refuse")}
                            onDropTask={() => dragged && file(dragged, item.thread)}
                          />
                        ) : (
                          <TaskCardView
                            key={item.key}
                            task={item.task}
                            agents={agentsById}
                            now={now}
                            onOpen={() => onOpenTask(item.task.id)}
                            onAction={(action) => act(item.task, action)}
                            onLabel={onLabel}
                            onAddToThread={() => setFiling(item.task)}
                            onDrag={(dragging) => setDraggedId(dragging ? item.task.id : undefined)}
                            dragging={dragged?.id === item.task.id}
                          />
                        ),
                      )}
                      {cards.length === 0 && (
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

      <Modal open={!!filing} onClose={() => setFiling(undefined)} title="Add to a thread" description={filing?.title} width={440}>
        {filing && (
          <ThreadPicker
            workspace={filing.workspace}
            statuses={filing.status === "done" ? "active,paused,done" : "active,paused"}
            onPick={(thread) => file(filing, thread)}
            onNew={async () => {
              try {
                const thread = await createThread({ title: filing.title, workspace: filing.workspace, task_ids: [filing.id] });
                setFiling(undefined);
                onOpenThread(thread.id);
                await live.refresh();
              } catch (err) {
                toast(err instanceof Error ? err.message : "API error", "error");
              }
            }}
          />
        )}
      </Modal>
      <Modal
        open={creatingThread}
        onClose={() => setCreatingThread(false)}
        title="New thread"
        description="A line of work toward a goal. Add its tasks from the thread, or let agents put theirs on it."
      >
        <NewThreadForm
          onCreate={async (title, goal) => {
            try {
              const thread = await createThread({ title, goal: goal || undefined, workspace });
              setCreatingThread(false);
              onOpenThread(thread.id);
              await live.refresh();
            } catch (err) {
              toast(err instanceof Error ? err.message : "API error", "error");
            }
          }}
        />
      </Modal>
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
