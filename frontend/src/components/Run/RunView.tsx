import { useEffect, useRef, useState, type ReactNode } from "react";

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
  taskAction,
  updateTask,
  type TaskAction,
} from "../../lib/api";
import { TASK_STATUS_LABEL, formatSeconds, isLive, isTyping, timeAgo } from "../../lib/format";
import { useTaskLive } from "../../lib/useLive";
import type { Brainstorm, KnowledgePage, Task, TaskUsage, Thread, ThreadDetail, WorkSession } from "../../lib/types";
import { ThreadPicker } from "../Threads/ThreadPicker";
import { Crumbs } from "../ui/Crumbs";
import { Icon } from "../ui/Icon";
import { InlineCode } from "../ui/InlineCode";
import { Menu, MenuItem } from "../ui/Menu";
import { SessionChips } from "../ui/SessionChip";
import { TokenChip } from "../ui/TokenChip";
import { StateLabel } from "../ui/StateLabel";
import { useToast } from "../ui/Toast";
import { ActivityDrawer } from "./ActivityDrawer";
import { ActivityFeed, Composer } from "./ActivityFeed";
import { AgentTree } from "./AgentTree";
import { Conversation } from "./Conversation";
import { MergeDialog } from "./MergeDialog";
import { PlanEditor } from "./PlanEditor";
import { Timeline } from "./Timeline";

interface TaskViewProps {
  taskId: number;
  now: number;
  onBack: () => void;
  onDeleted: () => void;
  onOpenTask: (id: number) => void;
  onOpenBrainstorm: (id: number) => void;
  onOpenThread: (id: number) => void;
  onOpenPage: (id: number) => void;
}

type Tab = "conversation" | "activity" | "timeline";

const TABS: [Tab, string][] = [
  ["conversation", "Conversation"],
  ["activity", "Activity"],
  ["timeline", "Timeline"],
];

const STATE_TONE: Record<Task["status"], string> = {
  todo: "text-fg-subtle",
  in_progress: "text-accent",
  paused: "text-st-hold",
  done: "text-st-done",
  cancelled: "text-fg-subtle",
};

const ACTION_TOAST: Record<TaskAction, string> = {
  pause: "Paused — agents will wait for you",
  resume: "Resumed — agents continue",
  cancel: "Stopped — agents will stop working on it",
  reopen: "Reopened",
};

export const TaskView = ({ taskId, now, onBack, onDeleted, onOpenTask, onOpenBrainstorm, onOpenThread, onOpenPage }: TaskViewProps) => {
  const live = useTaskLive(taskId);
  const toast = useToast();
  const [selectedAgentId, setSelectedAgentId] = useState<number | undefined>();
  const [openActivityId, setOpenActivityId] = useState<number | undefined>();
  const [tab, setTab] = useState<Tab>("conversation");
  const [addSignal, setAddSignal] = useState(0);
  const [merging, setMerging] = useState(false);
  const [usage, setUsage] = useState<TaskUsage | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const { task, activities, agents } = live;
  const place = useThreadOf(task);

  // tokens move with every reply: refresh with the task and every 20 s
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchTaskUsage(taskId)
        .then((u) => !cancelled && setUsage(u))
        .catch(() => undefined);
    load();
    const id = window.setInterval(load, 20000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [taskId, task?.version]);

  useEffect(() => {
    document.title = task ? `${task.title} · Lineo` : "Lineo";
  }, [task]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "n") {
        e.preventDefault();
        setAddSignal((v) => v + 1);
      } else if (e.key === "m") {
        e.preventDefault();
        composerRef.current?.focus();
      } else if (["1", "2", "3"].includes(e.key)) setTab(TABS[Number(e.key) - 1][0]);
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
      <div className="page page-wide flex flex-col gap-3">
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
  };
  const liveAgents = agents.filter((a) => a.taskId === task.id && isLive(a, now));
  // who did something here: a session's other subagents only add noise
  const involved = agents.filter(
    (a) =>
      liveAgents.includes(a) || a.todos.length > 0 || (live.timing?.perAgent[a.id] ?? 0) > 0 || activities.some((x) => x.assigneeAgentId === a.id),
  );
  const openActivity = openActivityId != null ? activities.find((a) => a.id === openActivityId) : undefined;
  const isOpen = ["todo", "in_progress", "paused"].includes(task.status);

  const blocked = activities.find((a) => a.status === "blocked");
  const stuck = task.status === "in_progress" && blocked && counts.in_progress === 0;
  const outcome = task.summary || task.description;

  return (
    <div className="page page-wide">
      <Crumbs
        path={[
          { label: "Home", onOpen: onBack },
          ...(place ? [{ label: place.title, onOpen: () => onOpenThread(place.id) }] : task.workspace ? [{ label: task.workspace }] : []),
        ]}
      >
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
              <Icon name="more" size={17} strokeWidth={2.5} />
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
      </Crumbs>

      <StateLabel tone={stuck ? "text-st-blocked" : STATE_TONE[task.status]}>
        {stuck ? "Blocked" : task.status === "done" ? `Finished ${timeAgo(task.updatedAt, now)}` : TASK_STATUS_LABEL[task.status]}
        {task.status === "in_progress" && !stuck && liveAgents.length > 1 && `, ${liveAgents.length} agents working`}
      </StateLabel>

      <div className="mt-1.5 grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_288px]">
        <div className="min-w-0">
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
          {outcome && (
            <div className="mt-4 max-w-[64ch] whitespace-pre-wrap text-pretty break-words text-[17px] leading-7">
              <InlineCode text={outcome} />
            </div>
          )}
          {task.status === "paused" && <p className="mt-4 text-st-hold">Its agents are waiting. Change the steps or write to them, then resume.</p>}

          <section className="mt-12">
            <div className="mb-4 flex items-baseline gap-3">
              <h2 className="font-semibold">Steps</h2>
              {activities.length > 0 && (
                <span className="text-xs tabular-nums text-fg-subtle">
                  {counts.done} of {activities.length}
                </span>
              )}
            </div>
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
            />
          </section>

          <section className="mt-12">
            <div className="mb-6 flex gap-6 border-b border-line/10" role="tablist" aria-label="History">
              {TABS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => setTab(id)}
                  className={`-mb-px border-b-2 py-2 text-sm transition-colors ${
                    tab === id ? "border-fg font-medium text-fg" : "border-transparent text-fg-subtle hover:text-fg"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === "conversation" ? (
              <Conversation taskId={task.id} agents={agents} events={live.events} messages={live.messages} now={now} />
            ) : tab === "activity" ? (
              <ActivityFeed
                agents={agents}
                events={live.events}
                messages={live.messages}
                selectedAgentId={selectedAgentId}
                onClearAgent={() => setSelectedAgentId(undefined)}
              />
            ) : (
              <Timeline agents={agents} activities={activities} events={live.events} now={now} onOpenActivity={setOpenActivityId} />
            )}
          </section>
          {isOpen && (
            <div className="sticky bottom-4 z-20 mt-8">
              <Composer taskId={task.id} agents={agents} onError={onError} composerRef={composerRef} />
            </div>
          )}
        </div>

        <aside className="flex min-w-0 flex-col gap-9 lg:pt-3">
          {task.summary && task.description && (
            <section>
              <h2 className="panel-title mb-1.5">What was asked</h2>
              <p className="whitespace-pre-wrap break-words text-sm text-fg-muted">
                <InlineCode text={task.description} />
              </p>
            </section>
          )}
          {(involved.length > 1 || (isOpen && involved.some((a) => a.todos.length > 0))) && (
            <AgentTree
              agents={involved}
              activities={activities}
              agentSeconds={live.timing?.perAgent}
              now={now}
              closed={!isOpen}
              selectedAgentId={selectedAgentId}
              onSelectAgent={(id) => {
                setSelectedAgentId(id);
                if (id != null) setTab("activity");
              }}
            />
          )}
          <TaskPages taskId={task.id} version={task.version} status={task.status} onOpen={onOpenPage} />
          <section>
            <h2 className="panel-title mb-1.5">Where it belongs</h2>
            <div className="flex flex-col items-start gap-1.5">
              <ThreadPlace
                task={task}
                thread={place}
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
          </section>
          <details className="group/details">
            <summary className="cursor-pointer text-sm font-medium text-fg-subtle transition-colors hover:text-fg">Details</summary>
            <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              {live.timing && live.timing.work > 0 && (
                <>
                  <Detail label="Work">{formatSeconds(live.timing.work)}</Detail>
                  <Detail label="Start to end">{formatSeconds(live.timing.elapsed)}</Detail>
                  {live.timing.agent > live.timing.work + 60 && <Detail label="Sum of the agents">{formatSeconds(live.timing.agent)}</Detail>}
                </>
              )}
              {usage && (
                <Detail label="Tokens">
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
                </Detail>
              )}
              {involved.length === 1 && <Detail label="Agent">{involved[0].name}</Detail>}
              {(["model", "branch", "client"] as const).map((key) => {
                const values = task.labels.filter((l) => l.key === key).map((l) => l.value);
                return values.length ? (
                  <Detail key={key} label={key[0].toUpperCase() + key.slice(1)}>
                    {values.join(", ")}
                  </Detail>
                ) : null;
              })}
              <Detail label="Started by">{task.createdBy === "agent" ? "an agent" : "you"}</Detail>
              <Detail label="Updated">{timeAgo(task.updatedAt, now)}</Detail>
              <Detail label="Task">#{task.id}</Detail>
              {!live.connected && <Detail label="Live updates">reconnecting</Detail>}
            </dl>
            <TaskSessions taskId={task.id} version={task.version} />
          </details>
        </aside>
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

const Detail = ({ label, children }: { label: string; children: ReactNode }) => (
  <>
    <dt className="text-fg-subtle">{label}</dt>
    <dd className="break-words text-right text-fg-muted">{children}</dd>
  </>
);

const TitleEditor = ({ task, onSave }: { task: Task; onSave: (changes: { title?: string; description?: string | null }) => Promise<void> }) => {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");

  if (editing) {
    return (
      <form
        className="flex max-w-3xl flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setEditing(false);
          await onSave({ title: title.trim() || task.title, description: description.trim() || null });
        }}
        onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
      >
        <input autoFocus className="field text-base font-semibold" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea
          className="field resize-none"
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Context and goal for the agents"
        />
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
      className="group block text-left"
      title="Edit title and description"
    >
      <h1 className="page-title">
        {task.title}
        <Icon name="pencil" size={14} className="on-hover ml-2 inline text-fg-subtle" />
      </h1>
      {!task.description && !task.summary && <span className="mt-2 block text-fg-subtle">Add a description for the agents</span>}
    </button>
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
    <span className="group flex w-full items-start gap-1 text-sm text-fg-muted">
      <button
        type="button"
        onClick={() => onOpen(id)}
        className="min-w-0 flex-1 py-1 text-left transition-colors hover:text-fg"
        title="Open the brainstorm this task came out of"
      >
        Came out of “{title ?? "a discussion"}”
      </button>
      <button
        type="button"
        onClick={() => confirm("Unlink this task from the brainstorm? The brainstorm stays.") && onUnlink()}
        className="btn-icon on-hover shrink-0"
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
        className="py-1 text-sm text-fg-subtle transition-colors hover:text-fg"
        title="Say which brainstorm this task came out of"
      >
        Link to a discussion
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
  const shown = (items ?? []).filter((b) => !q || (b.title ?? "").toLowerCase().includes(q) || b.notes.some((n) => n.text.toLowerCase().includes(q)));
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

/** The thread a task is on, reloaded when the task changes. */
const useThreadOf = (task: Task | null) => {
  const [thread, setThread] = useState<ThreadDetail | null>(null);
  const [id, version] = [task?.threadId, task?.version];
  useEffect(() => {
    if (id == null) return setThread(null);
    let cancelled = false;
    fetchThread(id)
      .then((t) => !cancelled && setThread(t))
      .catch(() => !cancelled && setThread(null));
    return () => {
      cancelled = true;
    };
  }, [id, version]);
  return thread;
};

/** Where the task sits on its thread, or a picker to put it on one. */
const ThreadPlace = ({
  task,
  thread,
  onOpen,
  onChange,
  onCreate,
}: {
  task: Task;
  thread: ThreadDetail | null;
  onOpen: (id: number) => void;
  onChange: (threadId: number | null, message: string) => void;
  onCreate: (title: string) => void;
}) => {
  if (task.threadId != null) {
    const index = thread ? thread.tasks.findIndex((t) => t.id === task.id) : -1;
    return (
      <span className="group flex w-full items-start gap-1 text-sm text-fg-muted">
        <button
          type="button"
          onClick={() => onOpen(task.threadId!)}
          className="min-w-0 flex-1 py-1 text-left transition-colors hover:text-fg"
          title="Open the thread this task is on"
        >
          {index >= 0 && thread ? `Task ${index + 1} of ${thread.tasks.length} on “${thread.title}”` : "On a line of work"}
        </button>
        <button
          type="button"
          onClick={() => confirm("Take this task off the thread? The thread stays.") && onChange(null, "Taken off the thread")}
          className="btn-icon on-hover shrink-0"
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
          className="py-1 text-sm text-fg-subtle transition-colors hover:text-fg"
          title="Put this task on a line of work"
        >
          Add to a thread
        </button>
      )}
    >
      {(close) => (
        <div className="w-80">
          <ThreadPicker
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
        </div>
      )}
    </Menu>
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
    <section>
      <h2 className="panel-title mb-1.5">What it taught the project</h2>
      {pages.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onOpen(p.id)}
          className="block w-full py-1 text-left text-sm text-fg-muted transition-colors hover:text-fg"
        >
          {p.title}
        </button>
      ))}
    </section>
  );
};
