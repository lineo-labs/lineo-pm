import { useEffect, useRef, useState } from "react";

import {
  deleteTask,
  exportActivitiesUrl,
  fetchBrainstorm,
  fetchBrainstorms,
  fetchTaskSessions,
  fetchTaskPages,
  fetchTaskUsage,
  createThread,
  fetchThread,
  fetchThreads,
  taskAction,
  updateTask,
  type TaskAction,
} from "../../lib/api";
import { TASK_STATUS_LABEL, formatSeconds, isLive, isTyping, timeAgo } from "../../lib/format";
import { useTaskLive } from "../../lib/useLive";
import type { Brainstorm, KnowledgePage, Task, TaskUsage, Thread, ThreadDetail, WorkSession } from "../../lib/types";
import { Avatar } from "../ui/Avatar";
import { Icon } from "../ui/Icon";
import { LabelChips } from "../ui/LabelChips";
import { Menu, MenuItem } from "../ui/Menu";
import { SessionChips } from "../ui/SessionChip";
import { TokenChip } from "../ui/TokenChip";
import { TaskStatusIcon } from "../ui/StatusIcon";
import { useToast } from "../ui/Toast";
import { ActivityDrawer } from "./ActivityDrawer";
import { ActivityPanel } from "./ActivityFeed";
import { AgentTree } from "./AgentTree";
import { ApprovalBanner } from "./ApprovalBanner";
import { MergeDialog } from "./MergeDialog";
import { PlanEditor } from "./PlanEditor";
import { Timeline } from "./Timeline";

interface TaskViewProps {
  taskId: number;
  now: number;
  onBack: () => void;
  onOpenWorkspace: (workspace: string) => void;
  onDeleted: () => void;
  onOpenTask: (id: number) => void;
  onOpenBrainstorm: (id: number) => void;
  onOpenThread: (id: number) => void;
  onOpenPage: (id: number) => void;
}

type Tab = "activities" | "timeline";

const ACTION_TOAST: Record<TaskAction, string> = {
  pause: "Paused — agents will wait for you",
  resume: "Resumed — agents continue",
  cancel: "Stopped — agents will stop working on it",
  reopen: "Reopened",
};

export const TaskView = ({ taskId, now, onBack, onOpenWorkspace, onDeleted, onOpenTask, onOpenBrainstorm, onOpenThread, onOpenPage }: TaskViewProps) => {
  const live = useTaskLive(taskId);
  const toast = useToast();
  const [selectedAgentId, setSelectedAgentId] = useState<number | undefined>();
  const [openActivityId, setOpenActivityId] = useState<number | undefined>();
  const [tab, setTab] = useState<Tab>("activities");
  const [addSignal, setAddSignal] = useState(0);
  const [merging, setMerging] = useState(false);
  const [usage, setUsage] = useState<TaskUsage | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const { task, activities, agents } = live;

  // tokens move with every reply: refresh with the task and every 20 s
  useEffect(() => {
    let cancelled = false;
    const load = () => fetchTaskUsage(taskId).then((u) => !cancelled && setUsage(u)).catch(() => undefined);
    load();
    const id = window.setInterval(load, 20000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [taskId, task?.version]);
  const waiting = activities.filter((a) => a.approvalStatus === "pending");

  useEffect(() => {
    const base = task ? `${task.title} · Lineo` : "Lineo";
    document.title = waiting.length ? `(${waiting.length}) Waiting · ${base}` : base;
  }, [task, waiting.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "n") {
        e.preventDefault();
        setTab("activities");
        setAddSignal((v) => v + 1);
      } else if (e.key === "m") {
        e.preventDefault();
        composerRef.current?.focus();
      } else if (e.key === "1") setTab("activities");
      else if (e.key === "2") setTab("timeline");
      else if (e.key === "Escape" && openActivityId == null) onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack, openActivityId]);

  useEffect(() => {
    if (live.error) toast(live.error, "error");
  }, [live.error, toast]);

  if (!task) {
    return (
      <div className="flex flex-col gap-3 p-6">
        <div className="skeleton h-4 w-40" />
        <div className="skeleton h-7 w-80" />
        <div className="skeleton h-4 w-96" />
      </div>
    );
  }

  const onError = (message: string) => toast(message, "error");
  const act = async (action: TaskAction) => {
    if (action === "cancel" && !confirm(`Stop “${task.title}”? Its agents will stop working on it.`)) return;
    try {
      await taskAction(task.id, action);
      await live.refresh();
      toast(ACTION_TOAST[action], "success");
    } catch (err) {
      onError(err instanceof Error ? err.message : "API error");
    }
  };

  const counts = {
    done: activities.filter((t) => t.status === "done").length,
    in_progress: activities.filter((t) => t.status === "in_progress").length,
    blocked: activities.filter((t) => t.status === "blocked").length,
  };
  const liveAgents = agents.filter((a) => a.taskId === task.id && isLive(a, now));
  const openActivity = openActivityId != null ? activities.find((a) => a.id === openActivityId) : undefined;
  const isOpen = ["todo", "in_progress", "paused"].includes(task.status);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-b border-line/[0.06] px-6 pb-3.5 pt-4">
        <div className="flex items-center gap-3">
          <nav className="flex min-w-0 items-center gap-2 text-sm">
            <button type="button" onClick={onBack} className="text-fg-subtle transition-colors hover:text-fg">
              Board
            </button>
            {task.workspace && (
              <>
                <Icon name="chevronRight" size={13} className="text-fg-faint" />
                <button
                  type="button"
                  onClick={() => onOpenWorkspace(task.workspace!)}
                  className="text-fg-subtle transition-colors hover:text-fg"
                >
                  {task.workspace}
                </button>
              </>
            )}
          </nav>
          <StatusPill task={task} connected={live.connected} />
          <div className="ml-auto flex items-center gap-2">
            {liveAgents.length > 0 && (
              <div className="mr-1 hidden items-center sm:flex">
                <div className="flex -space-x-1.5">
                  {liveAgents.slice(0, 4).map((a) => (
                    <span key={a.id} className="rounded-full ring-2 ring-canvas">
                      <Avatar agent={a} size={22} />
                    </span>
                  ))}
                </div>
                <span className="ml-2 text-xs text-fg-subtle">{liveAgents.length} working</span>
              </div>
            )}
            {task.status === "paused" ? (
              <button type="button" className="btn-primary" onClick={() => act("resume")}>
                <Icon name="play" size={12} />
                Resume
              </button>
            ) : (
              isOpen && (
                <button type="button" className="btn-secondary" onClick={() => act("pause")}>
                  <Icon name="pause" size={13} />
                  Pause
                </button>
              )
            )}
            {isOpen ? (
              <button type="button" className="btn-secondary hover:border-st-danger/40 hover:text-st-danger" onClick={() => act("cancel")}>
                <Icon name="stop" size={12} />
                Stop
              </button>
            ) : (
              <button type="button" className="btn-secondary" onClick={() => act("reopen")}>
                Reopen
              </button>
            )}
            <Menu
              align="right"
              trigger={({ toggle }) => (
                <button type="button" className="btn-icon" onClick={toggle} aria-label="More actions">
                  <Icon name="more" size={16} />
                </button>
              )}
            >
              {(close) => (
                <>
                  <MenuItem
                    onSelect={() => {
                      close();
                      window.location.href = exportActivitiesUrl(task.id);
                    }}
                  >
                    <Icon name="download" size={14} /> Export CSV
                  </MenuItem>
                  <MenuItem
                    onSelect={() => {
                      close();
                      setMerging(true);
                    }}
                  >
                    <Icon name="layers" size={14} /> Merge into another task…
                  </MenuItem>
                  <MenuItem
                    onSelect={async () => {
                      close();
                      if (!confirm(`Delete “${task.title}” and its history? This can't be undone.`)) return;
                      try {
                        await deleteTask(task.id);
                        toast("Task deleted", "success");
                        onDeleted();
                      } catch (err) {
                        onError(err instanceof Error ? err.message : "API error");
                      }
                    }}
                  >
                    <span className="flex items-center gap-2 text-st-danger">
                      <Icon name="trash" size={14} /> Delete task
                    </span>
                  </MenuItem>
                </>
              )}
            </Menu>
          </div>
        </div>

        <TitleEditor
          task={task}
          onSave={async (changes) => {
            try {
              await updateTask(task.id, changes);
              await live.refresh();
              toast("Saved — agents see it on their next action", "success");
            } catch (err) {
              onError(err instanceof Error ? err.message : "API error");
            }
          }}
        />

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          <ProgressBar total={activities.length} {...counts} waiting={waiting.length} />
          {live.timing && live.timing.work > 0 && (
            <span className="flex items-center gap-3 text-xs tabular-nums text-fg-muted">
              <span className="inline-flex items-center gap-1" title="Wall-clock time during which at least one agent was working">
                <Icon name="clock" size={12} className="text-fg-subtle" />
                {formatSeconds(live.timing.work)} working
              </span>
              <span className="text-fg-subtle" title="From the first start to the end (or now)">
                {formatSeconds(live.timing.elapsed)} elapsed
              </span>
              {live.timing.agent > live.timing.work + 60 && (
                <span className="text-fg-subtle" title="Sum of every agent's working time: subagents ran in parallel">
                  {formatSeconds(live.timing.agent)} agent time
                </span>
              )}
            </span>
          )}
          <span className="flex flex-wrap items-center gap-1.5 text-2xs text-fg-faint">
            {usage && (
              <TokenChip
                tokens={usage.total}
                showLineo
                extra={[
                  ...usage.perModel.map((m) => `${m.model}: ${m.output.toLocaleString()} out`),
                  ...Object.entries(usage.lineo)
                    .slice(0, 6)
                    .map(([name, v]) => `Lineo · ${name}: ${(v.in + v.out).toLocaleString()}`),
                ]}
              />
            )}
            <LabelChips labels={task.labels} keys={["branch", "model", "client"]} max={10} />
            {task.createdBy === "agent" ? "Started by an agent" : "Written by you"} · updated {timeAgo(task.updatedAt, now)}
          </span>
        </div>
        {task.summary && (
          <div className="mt-3 max-w-3xl rounded-lg border border-st-done/15 bg-st-done/[0.05] px-3 py-2 text-sm text-fg-muted">
            <span className="mb-0.5 block text-2xs font-semibold uppercase tracking-wider text-st-done/80">Summary</span>
            {task.summary}
          </div>
        )}
        <TaskSessions taskId={task.id} version={task.version} />
        <TaskPages taskId={task.id} version={task.version} status={task.status} onOpen={onOpenPage} />
        <div className="flex flex-wrap items-center gap-2">
        <ThreadPlace
          task={task}
          onOpen={onOpenThread}
          onChange={async (threadId, message) => {
            try {
              await updateTask(task.id, { thread_id: threadId });
              await live.refresh();
              toast(message, "success");
            } catch (err) {
              onError(err instanceof Error ? err.message : "API error");
            }
          }}
          onCreate={async (title) => {
            try {
              const thread = await createThread({ title, workspace: task.workspace, task_ids: [task.id] });
              await live.refresh();
              toast(`Thread “${thread.title}” started with this task`, "success");
            } catch (err) {
              onError(err instanceof Error ? err.message : "API error");
            }
          }}
        />
        {task.brainstormId == null ? (
          <BrainstormPicker
            workspace={task.workspace}
            onPick={async (brainstorm) => {
              try {
                await updateTask(task.id, { brainstorm_id: brainstorm.id });
                await live.refresh();
                toast(`Linked to “${brainstorm.title || "Untitled discussion"}”`, "success");
              } catch (err) {
                onError(err instanceof Error ? err.message : "API error");
              }
            }}
          />
        ) : (
          <BrainstormOrigin
            id={task.brainstormId}
            onOpen={onOpenBrainstorm}
            onUnlink={async () => {
              try {
                await updateTask(task.id, { brainstorm_id: null });
                await live.refresh();
                toast("Unlinked from the brainstorm", "success");
              } catch (err) {
                onError(err instanceof Error ? err.message : "API error");
              }
            }}
          />
        )}
        </div>
      </header>

      {task.status === "paused" && (
        <div className="flex items-center gap-3 border-b border-st-hold/20 bg-st-hold/[0.06] px-6 py-2.5 text-sm text-st-hold">
          <Icon name="pause" size={14} />
          Paused — agents on this task are waiting. Edit activities or message them, then resume.
          <button type="button" className="btn-secondary ml-auto h-7 text-xs" onClick={() => act("resume")}>
            Resume
          </button>
        </div>
      )}

      <ApprovalBanner taskId={task.id} activities={activities} agents={agents} now={now} onDone={live.refresh} onError={onError} />

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)_320px] xl:grid-cols-[264px_minmax(0,1fr)_360px]">
        <div className="scroll-thin min-h-0 overflow-y-auto border-line/[0.06] px-4 py-4 lg:border-r">
          <AgentTree
            agents={agents}
            activities={activities}
            agentSeconds={live.timing?.perAgent}
            now={now}
            selectedAgentId={selectedAgentId}
            onSelectAgent={setSelectedAgentId}
            onConnect={() => undefined}
          />
        </div>

        <section className="flex min-h-0 flex-col">
          <div className="flex items-center gap-1 border-b border-line/[0.06] px-6" role="tablist">
            {(
              [
                ["activities", "Activities", "list", "1"],
                ["timeline", "Timeline", "timeline", "2"],
              ] as const
            ).map(([id, label, icon, key]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-selected={tab === id}
                role="tab"
                className={`relative flex h-10 items-center gap-1.5 px-2.5 text-sm transition-colors ${
                  tab === id ? "text-fg" : "text-fg-subtle hover:text-fg-muted"
                }`}
              >
                <Icon name={icon} size={14} />
                {label}
                <span className="kbd ml-1 hidden xl:inline-flex">{key}</span>
                {tab === id && <span className="absolute inset-x-2 -bottom-px h-px bg-fg" />}
              </button>
            ))}
            <span className="ml-auto hidden text-2xs text-fg-faint md:block">
              click an activity to see what the agents did · <span className="kbd">N</span> new · <span className="kbd">M</span> message
            </span>
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {tab === "activities" ? (
              <PlanEditor
                taskId={task.id}
                version={task.version}
                activities={activities}
                agents={agents}
                now={now}
                addSignal={addSignal}
                onActivitiesChange={live.setActivities}
                onOpenActivity={setOpenActivityId}
                onError={onError}
                onRefresh={live.refresh}
                tokens={usage?.perActivity}
              />
            ) : (
              <Timeline agents={agents} activities={activities} events={live.events} now={now} onOpenActivity={setOpenActivityId} />
            )}
          </div>
        </section>

        <div className="flex min-h-[420px] flex-col border-line/[0.06] lg:min-h-0 lg:border-l">
          <ActivityPanel
            taskId={task.id}
            agents={agents}
            events={live.events}
            messages={live.messages}
            selectedAgentId={selectedAgentId}
            onClearAgent={() => setSelectedAgentId(undefined)}
            onError={onError}
            composerRef={composerRef}
          />
        </div>
      </div>

      <MergeDialog
        task={task}
        open={merging}
        onClose={() => setMerging(false)}
        onError={onError}
        onMerged={(into) => {
          setMerging(false);
          toast("Merged", "success");
          onOpenTask(into);
        }}
      />

      {openActivity && (
        <ActivityDrawer
          taskId={task.id}
          activity={openActivity}
          index={activities.indexOf(openActivity) + 1}
          agents={agents}
          liveEvents={live.events}
          now={now}
          onClose={() => setOpenActivityId(undefined)}
        />
      )}
    </div>
  );
};

const StatusPill = ({ task, connected }: { task: Task; connected: boolean }) => (
  <span className="inline-flex items-center gap-1.5 rounded-full border border-line/10 px-2 py-0.5 text-2xs font-medium text-fg-muted">
    <TaskStatusIcon status={task.status} size={12} />
    {TASK_STATUS_LABEL[task.status]}
    <span className={`ml-0.5 h-1.5 w-1.5 rounded-full ${connected ? "animate-breathe bg-st-done" : "bg-fg-faint"}`} title={connected ? "Live" : "Offline"} />
  </span>
);

const TitleEditor = ({ task, onSave }: { task: Task; onSave: (changes: { title?: string; description?: string | null }) => Promise<void> }) => {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");

  if (editing) {
    return (
      <form
        className="mt-2 flex max-w-3xl flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setEditing(false);
          await onSave({ title: title.trim() || task.title, description: description.trim() || null });
        }}
        onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
      >
        <input autoFocus className="field text-base font-semibold" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea className="field resize-none" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Context and goal for the agents" />
        <div className="flex gap-2">
          <button type="submit" className="btn-primary">
            Save
          </button>
          <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      </form>
    );
  }
  return (
    <button
      type="button"
      onClick={() => {
        setTitle(task.title);
        setDescription(task.description ?? "");
        setEditing(true);
      }}
      className="group mt-2 block max-w-3xl text-left"
      title="Edit title and description"
    >
      <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
        {task.title}
        <Icon name="pencil" size={13} className="text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" />
      </h1>
      {task.description ? (
        <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm text-fg-muted">{task.description}</p>
      ) : (
        <p className="mt-1 text-sm text-fg-subtle">Add a description for the agents</p>
      )}
    </button>
  );
};

interface ProgressBarProps {
  total: number;
  done: number;
  in_progress: number;
  blocked: number;
  waiting: number;
}

const ProgressBar = ({ total, done, in_progress, blocked, waiting }: ProgressBarProps) => {
  if (total === 0) return null;
  const pct = (n: number) => `${(n / total) * 100}%`;
  return (
    <div className="flex min-w-[280px] flex-1 items-center gap-3">
      <div className="flex h-1.5 max-w-md flex-1 overflow-hidden rounded-full bg-line/[0.07]">
        <span className="bg-st-done transition-all duration-500" style={{ width: pct(done) }} />
        <span className="bg-st-progress transition-all duration-500" style={{ width: pct(in_progress) }} />
        <span className="bg-st-blocked transition-all duration-500" style={{ width: pct(blocked) }} />
        <span className="bg-st-hold transition-all duration-500" style={{ width: pct(waiting) }} />
      </div>
      <span className="text-xs tabular-nums text-fg-subtle">
        <span className="font-medium text-fg">{done}</span>/{total} done
        {in_progress > 0 && <span className="text-st-progress"> · {in_progress} in progress</span>}
        {blocked > 0 && <span className="text-st-blocked"> · {blocked} blocked</span>}
        {waiting > 0 && <span className="text-st-hold"> · {waiting} waiting for you</span>}
      </span>
    </div>
  );
};

/** The discussion this task came out of. */
const BrainstormOrigin = ({ id, onOpen, onUnlink }: { id: number; onOpen: (id: number) => void; onUnlink: () => void }) => {
  const [title, setTitle] = useState<string | undefined>();
  useEffect(() => {
    let cancelled = false;
    fetchBrainstorm(id)
      .then((b) => !cancelled && setTitle(b.title || "Untitled discussion"))
      .catch(() => !cancelled && setTitle(undefined));
    return () => {
      cancelled = true;
    };
  }, [id]);
  return (
    <span className="mt-3 inline-flex max-w-full items-center rounded-lg border border-accent/20 bg-accent/[0.06] text-xs text-accent-fg">
      <button
        type="button"
        onClick={() => onOpen(id)}
        className="inline-flex min-w-0 items-center gap-1.5 rounded-l-lg py-1 pl-2.5 pr-1.5 transition-colors hover:bg-accent/10"
        title="Open the brainstorm this task came out of"
      >
        <Icon name="brain" size={13} />
        <span className="text-fg-subtle">Came out of</span>
        <span className="truncate font-medium">{title ?? "a brainstorm"}</span>
        <Icon name="chevronRight" size={12} />
      </button>
      <button
        type="button"
        onClick={() => confirm("Unlink this task from the brainstorm? The brainstorm stays.") && onUnlink()}
        className="rounded-r-lg border-l border-accent/20 px-1.5 py-1 text-fg-subtle transition-colors hover:bg-accent/10 hover:text-fg"
        title="Not related: unlink"
        aria-label="Unlink from the brainstorm"
      >
        <Icon name="x" size={12} />
      </button>
    </span>
  );
};

/** The sessions that worked on the task, refreshed when the task changes. */
const TaskSessions = ({ taskId, version }: { taskId: number; version: number }) => {
  const [sessions, setSessions] = useState<WorkSession[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetchTaskSessions(taskId)
      .then((data) => !cancelled && setSessions(data))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [taskId, version]);
  return <SessionChips sessions={sessions} className="mt-2" />;
};

/** Link the task to the brainstorm it came out of, chosen by the human. */
const BrainstormPicker = ({ workspace, onPick }: { workspace?: string; onPick: (brainstorm: Brainstorm) => void }) => (
  <Menu
    trigger={({ toggle }) => (
      <button
        type="button"
        onClick={toggle}
        className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-line/15 px-2.5 py-1 text-xs text-fg-subtle transition-colors hover:border-accent/40 hover:text-accent-fg"
        title="Say which brainstorm this task came out of"
      >
        <Icon name="brain" size={13} />
        Link to a brainstorm
      </button>
    )}
  >
    {(close) => (
      <BrainstormChoices
        workspace={workspace}
        onPick={(b) => {
          close();
          onPick(b);
        }}
      />
    )}
  </Menu>
);

const BrainstormChoices = ({ workspace, onPick }: { workspace?: string; onPick: (brainstorm: Brainstorm) => void }) => {
  const [items, setItems] = useState<Brainstorm[] | null>(null);
  const [query, setQuery] = useState("");
  useEffect(() => {
    let cancelled = false;
    fetchBrainstorms({ workspace })
      .then((data) => !cancelled && setItems(data))
      .catch(() => !cancelled && setItems([]));
    return () => {
      cancelled = true;
    };
  }, [workspace]);
  const q = query.trim().toLowerCase();
  const shown = (items ?? []).filter(
    (b) => !q || (b.title ?? "").toLowerCase().includes(q) || b.notes.some((n) => n.text.toLowerCase().includes(q)),
  );
  return (
    <div className="w-80">
      <input
        autoFocus
        className="field mb-1 h-8 py-1 text-xs"
        placeholder="Find a brainstorm…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="scroll-thin max-h-72 overflow-y-auto">
        {items === null ? (
          <div className="skeleton m-1 h-8" />
        ) : shown.length === 0 ? (
          <p className="px-2 py-2 text-xs text-fg-subtle">{items.length ? "No brainstorm matches." : "No brainstorms yet."}</p>
        ) : (
          shown.map((b) => (
            <MenuItem key={b.id} onSelect={() => onPick(b)}>
              <Icon name="brain" size={13} className="shrink-0 text-accent-fg" />
              <span className="min-w-0 flex-1 truncate">{b.title || "Untitled discussion"}</span>
              <span className="shrink-0 text-2xs text-fg-faint">
                {b.notes.length} notes · #{b.id}
              </span>
            </MenuItem>
          ))
        )}
      </div>
    </div>
  );
};

/** Where the task sits on its thread, or a picker to put it on one. */
const ThreadPlace = ({
  task,
  onOpen,
  onChange,
  onCreate,
}: {
  task: Task;
  onOpen: (id: number) => void;
  onChange: (threadId: number | null, message: string) => void;
  onCreate: (title: string) => void;
}) => {
  const [thread, setThread] = useState<ThreadDetail | null>(null);
  useEffect(() => {
    if (task.threadId == null) return setThread(null);
    let cancelled = false;
    fetchThread(task.threadId)
      .then((t) => !cancelled && setThread(t))
      .catch(() => !cancelled && setThread(null));
    return () => {
      cancelled = true;
    };
  }, [task.threadId, task.version]);

  if (task.threadId != null) {
    const index = thread ? thread.tasks.findIndex((t) => t.id === task.id) : -1;
    return (
      <span className="mt-3 inline-flex max-w-full items-center rounded-lg border border-accent/20 bg-accent/[0.06] text-xs text-accent-fg">
        <button
          type="button"
          onClick={() => onOpen(task.threadId!)}
          className="inline-flex min-w-0 items-center gap-1.5 rounded-l-lg py-1 pl-2.5 pr-1.5 transition-colors hover:bg-accent/10"
          title="Open the thread this task is on"
        >
          <Icon name="thread" size={13} />
          {index >= 0 && thread && (
            <span className="text-fg-subtle">
              Stop {index + 1} of {thread.tasks.length} on
            </span>
          )}
          <span className="truncate font-medium">{thread?.title ?? "its thread"}</span>
          <Icon name="chevronRight" size={12} />
        </button>
        <button
          type="button"
          onClick={() => confirm("Take this task off the thread? The thread stays.") && onChange(null, "Taken off the thread")}
          className="rounded-r-lg border-l border-accent/20 px-1.5 py-1 text-fg-subtle transition-colors hover:bg-accent/10 hover:text-fg"
          title="Take off the thread"
          aria-label="Take off the thread"
        >
          <Icon name="x" size={12} />
        </button>
      </span>
    );
  }
  return (
    <Menu
      trigger={({ toggle }) => (
        <button
          type="button"
          onClick={toggle}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-line/15 px-2.5 py-1 text-xs text-fg-subtle transition-colors hover:border-accent/40 hover:text-accent-fg"
          title="Put this task on a line of work"
        >
          <Icon name="thread" size={13} />
          Add to a thread
        </button>
      )}
    >
      {(close) => (
        <ThreadChoices
          workspace={task.workspace}
          onPick={(t) => {
            close();
            onChange(t.id, `On thread “${t.title}”`);
          }}
          onNew={() => {
            close();
            const title = prompt("Title of the new thread", task.title);
            if (title?.trim()) onCreate(title.trim());
          }}
        />
      )}
    </Menu>
  );
};

const ThreadChoices = ({
  workspace,
  onPick,
  onNew,
}: {
  workspace?: string;
  onPick: (thread: Thread) => void;
  onNew: () => void;
}) => {
  const [items, setItems] = useState<Thread[] | null>(null);
  const [query, setQuery] = useState("");
  useEffect(() => {
    let cancelled = false;
    fetchThreads({ workspace, status: "active,paused" })
      .then((data) => !cancelled && setItems(data))
      .catch(() => !cancelled && setItems([]));
    return () => {
      cancelled = true;
    };
  }, [workspace]);
  const q = query.trim().toLowerCase();
  const shown = (items ?? []).filter((t) => !q || t.title.toLowerCase().includes(q) || (t.goal ?? "").toLowerCase().includes(q));
  return (
    <div className="w-80">
      <input autoFocus className="field mb-1 h-8 py-1 text-xs" placeholder="Find a thread…" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="scroll-thin max-h-72 overflow-y-auto">
        {items === null ? (
          <div className="skeleton m-1 h-8" />
        ) : (
          shown.map((t) => (
            <MenuItem key={t.id} onSelect={() => onPick(t)}>
              <Icon name="thread" size={13} className="shrink-0 text-accent-fg" />
              <span className="min-w-0 flex-1 truncate">{t.title}</span>
              <span className="shrink-0 text-2xs text-fg-faint">{t.stops.length} stops</span>
            </MenuItem>
          ))
        )}
        {items !== null && shown.length === 0 && <p className="px-2 py-2 text-xs text-fg-subtle">No active thread matches.</p>}
      </div>
      <div className="mt-1 border-t border-line/[0.07] pt-1">
        <MenuItem onSelect={onNew}>
          <Icon name="plus" size={13} /> New thread with this task
        </MenuItem>
      </div>
    </div>
  );
};

/** The knowledge pages this task created or updated. */
const TaskPages = ({ taskId, version, status, onOpen }: { taskId: number; version: number; status: string; onOpen: (id: number) => void }) => {
  const [pages, setPages] = useState<KnowledgePage[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetchTaskPages(taskId)
      .then((data) => !cancelled && setPages(data))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [taskId, version, status]);
  if (!pages.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-2xs text-fg-subtle">
      <span>Knowledge it updated:</span>
      {pages.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onOpen(p.id)}
          className="inline-flex items-center gap-1 rounded-md border border-line/10 bg-surface-2 px-1.5 py-0.5 transition-colors hover:border-line/20 hover:text-fg"
        >
          <Icon name="book" size={11} />
          {p.title}
        </button>
      ))}
    </div>
  );
};

