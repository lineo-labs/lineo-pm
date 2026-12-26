import { useCallback, useEffect, useState } from "react";

import {
  addThreadNote,
  addThreadTask,
  deleteThread,
  deleteThreadNote,
  fetchBrainstorms,
  fetchThread,
  fetchThreadPages,
  linkThreadBrainstorm,
  planThreadTask,
  removeThreadTask,
  reorderThread,
  unlinkThreadBrainstorm,
  updateThread,
  updateThreadNote,
} from "../../lib/api";
import { TASK_STATUS_LABEL, isLive, isTyping, timeAgo } from "../../lib/format";
import type { Agent, Brainstorm, KnowledgePage, TaskCard, ThreadDetail, ThreadNote, ThreadStatus } from "../../lib/types";
import { Icon } from "../ui/Icon";
import { Menu, MenuItem } from "../ui/Menu";
import { useToast } from "../ui/Toast";
import { TokenChip } from "../ui/TokenChip";
import { MiniLine, Stop, THREAD_STATUS_LABEL, THREAD_STATUS_TONE, lineCounts } from "./line";

interface ThreadViewProps {
  threadId: number;
  boardTasks: TaskCard[];
  agents: Agent[];
  now: number;
  onBack: () => void;
  onOpenTask: (id: number) => void;
  onOpenBrainstorm: (id: number) => void;
  onOpenPage: (id: number) => void;
}

const REFRESH_MS = 10000;

/** One line of work: goal, where we are, its stops, and what feeds it. */
export const ThreadView = ({ threadId, boardTasks, agents, now, onBack, onOpenTask, onOpenBrainstorm, onOpenPage }: ThreadViewProps) => {
  const toast = useToast();
  const [thread, setThread] = useState<ThreadDetail | null>(null);
  const [pages, setPages] = useState<KnowledgePage[]>([]);
  const onError = useCallback((err: unknown) => toast(err instanceof Error ? err.message : "API error", "error"), [toast]);

  const load = useCallback(async () => {
    try {
      const [detail, written] = await Promise.all([fetchThread(threadId), fetchThreadPages(threadId)]);
      setThread(detail);
      setPages(written);
    } catch (err) {
      onError(err);
    }
  }, [threadId, onError]);

  useEffect(() => {
    load();
    const id = window.setInterval(load, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [load]);

  useEffect(() => {
    if (thread) document.title = `${thread.title} · Lineo`;
  }, [thread]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => !isTyping(e) && e.key === "Escape" && onBack();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  if (!thread) {
    return (
      <div className="flex flex-col gap-3 p-6">
        <div className="skeleton h-4 w-40" />
        <div className="skeleton h-7 w-80" />
        <div className="skeleton h-40 w-full max-w-3xl" />
      </div>
    );
  }

  /** Run a change that answers with the updated thread. */
  const apply = async (change: () => Promise<ThreadDetail>, message?: string) => {
    try {
      setThread(await change());
      // its pages follow from its tasks
      setPages(await fetchThreadPages(threadId));
      if (message) toast(message, "success");
    } catch (err) {
      onError(err);
    }
  };
  const agentName = (id?: number) => (id != null ? agents.find((a) => a.id === id)?.name ?? "an agent" : "you");
  const setStatus = (status: ThreadStatus, message: string) => apply(() => updateThread(thread.id, { status }), message);
  const counts = lineCounts(thread.stops);
  const onLine = new Set(thread.tasks.map((t) => t.id));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-b border-line/[0.06] px-6 pb-4 pt-4">
        <div className="flex items-center gap-3">
          <nav className="flex min-w-0 items-center gap-2 text-sm">
            <button type="button" onClick={onBack} className="text-fg-subtle transition-colors hover:text-fg">
              Board
            </button>
            {thread.workspace && (
              <>
                <Icon name="chevronRight" size={13} className="text-fg-faint" />
                <span className="text-fg-subtle">{thread.workspace}</span>
              </>
            )}
          </nav>
          <span className={`rounded-full px-2 py-0.5 text-2xs font-medium ${THREAD_STATUS_TONE[thread.status]}`}>
            {THREAD_STATUS_LABEL[thread.status]}
          </span>
          <div className="ml-auto flex items-center gap-2">
            {thread.status === "active" && (
              <button type="button" className="btn-secondary" onClick={() => setStatus("paused", "Paused")}>
                <Icon name="pause" size={13} /> Pause
              </button>
            )}
            {thread.status === "paused" && (
              <button type="button" className="btn-primary" onClick={() => setStatus("active", "Resumed")}>
                <Icon name="play" size={12} /> Resume
              </button>
            )}
            {(thread.status === "active" || thread.status === "paused") && (
              <button type="button" className="btn-secondary" onClick={() => setStatus("done", "Thread done")}>
                <Icon name="check" size={13} /> Done
              </button>
            )}
            {(thread.status === "done" || thread.status === "dropped") && (
              <button type="button" className="btn-secondary" onClick={() => setStatus("active", "Reopened")}>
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
                  {thread.status !== "dropped" && (
                    <MenuItem
                      onSelect={() => {
                        close();
                        setStatus("dropped", "Thread dropped");
                      }}
                    >
                      <Icon name="x" size={14} /> Drop thread
                    </MenuItem>
                  )}
                  <MenuItem
                    onSelect={async () => {
                      close();
                      if (!confirm(`Delete “${thread.title}”? Its tasks stay on the board.`)) return;
                      try {
                        await deleteThread(thread.id);
                        toast("Thread deleted", "success");
                        onBack();
                      } catch (err) {
                        onError(err);
                      }
                    }}
                  >
                    <span className="flex items-center gap-2 text-st-danger">
                      <Icon name="trash" size={14} /> Delete thread
                    </span>
                  </MenuItem>
                </>
              )}
            </Menu>
          </div>
        </div>

        <InlineEdit
          value={thread.title}
          className="mt-2 text-xl font-semibold tracking-tight"
          placeholder="Thread title"
          onSave={(title) => title && apply(() => updateThread(thread.id, { title }), "Renamed")}
        />
        <div className="mt-1 flex items-start gap-1.5 text-sm text-fg-muted">
          <span className="shrink-0 text-fg-subtle">Goal:</span>
          <InlineEdit
            value={thread.goal ?? ""}
            multiline
            className="min-w-0 flex-1"
            placeholder="What does “finished” mean?"
            onSave={(goal) => apply(() => updateThread(thread.id, { goal: goal || null }), "Goal saved")}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          <MiniLine stops={thread.stops} />
          <span className="text-2xs tabular-nums text-fg-subtle">
            {counts.done} done · {counts.now} now · {counts.planned} next
          </span>
          <TokenChip
            tokens={thread.tokens}
            showLineo
            extra={[`Total of the ${thread.tasks.length} task${thread.tasks.length === 1 ? "" : "s"} on the thread`]}
          />
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="scroll-thin min-h-0 overflow-y-auto border-line/[0.06] px-6 py-5 lg:border-r">
          <div className="mb-6 rounded-xl border border-line/[0.07] bg-surface/60 p-4">
            <div className="mb-2 flex items-center gap-2">
              <h2 className="panel-title">Where we are</h2>
              {thread.summaryUpdatedAt && (
                <span className="text-2xs text-fg-faint">
                  updated by {agentName(thread.summaryByAgentId)}, {timeAgo(thread.summaryUpdatedAt, now)}
                </span>
              )}
            </div>
            <InlineEdit
              value={thread.summary ?? ""}
              multiline
              className="text-sm text-fg-muted"
              placeholder="Nothing yet — agents write it when they finish a task of the thread."
              onSave={(summary) => apply(() => updateThread(thread.id, { summary: summary || null }), "Saved")}
            />
            <h2 className="panel-title mb-2 mt-4">What is missing</h2>
            <InlineEdit
              value={thread.missing ?? ""}
              multiline
              className="text-sm text-fg-muted"
              placeholder="What is left to do, most important first — new sessions see it in the project map."
              onSave={(missing) => apply(() => updateThread(thread.id, { missing: missing || null }), "Saved")}
            />
          </div>

          <h2 className="panel-title mb-3">The line</h2>
          {thread.tasks.length === 0 && (
            <p className="mb-3 text-sm text-fg-subtle">No stops yet: plan a task or add an existing one.</p>
          )}
          <ol className="relative">
            {thread.tasks.map((task, index) => (
              <StopRow
                key={task.id}
                task={task}
                first={index === 0}
                last={index === thread.tasks.length - 1}
                agents={agents}
                now={now}
                onOpen={() => onOpenTask(task.id)}
                onMove={(delta) => {
                  const ids = thread.tasks.map((t) => t.id);
                  const target = index + delta;
                  if (target < 0 || target >= ids.length) return;
                  [ids[index], ids[target]] = [ids[target], ids[index]];
                  apply(() => reorderThread(thread.id, ids));
                }}
                onRemove={() =>
                  confirm(`Take “${task.title}” off the thread? It stays on the board.`) &&
                  apply(() => removeThreadTask(thread.id, task.id), "Taken off the thread")
                }
              />
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap items-center gap-2 pl-7">
            <PlanInput onAdd={(title) => apply(() => planThreadTask(thread.id, title), "Planned")} />
            <ExistingTaskPicker
              tasks={boardTasks.filter((t) => !onLine.has(t.id) && (!thread.workspace || t.workspace === thread.workspace))}
              onPick={(task) => apply(() => addThreadTask(thread.id, task.id), `“${task.title}” is on the line`)}
            />
          </div>
        </section>

        <aside className="scroll-thin min-h-0 overflow-y-auto px-6 py-5">
          <h2 className="panel-title mb-3">Feeds it</h2>
          {thread.fedBy.length === 0 && <p className="mb-2 text-sm text-fg-subtle">No brainstorm feeds this thread yet.</p>}
          <ul className="flex flex-col gap-1.5">
            {thread.fedBy.map((b) => (
              <li key={b.id} className="group flex items-center gap-2 rounded-lg border border-line/[0.07] bg-surface/60 px-3 py-2">
                <Icon name="brain" size={13} className="shrink-0 text-accent-fg" />
                <button type="button" onClick={() => onOpenBrainstorm(b.id)} className="min-w-0 flex-1 truncate text-left text-sm hover:underline">
                  {b.title || "Untitled discussion"}
                </button>
                <span className="text-2xs text-fg-faint">{b.notes} notes</span>
                <button
                  type="button"
                  className="btn-icon h-6 w-6 opacity-0 group-hover:opacity-100"
                  title="Unlink"
                  onClick={() => apply(() => unlinkThreadBrainstorm(thread.id, b.id), "Unlinked")}
                >
                  <Icon name="x" size={12} />
                </button>
              </li>
            ))}
          </ul>
          <BrainstormLinker
            workspace={thread.workspace}
            exclude={new Set(thread.fedBy.map((b) => b.id))}
            onPick={(b) => apply(() => linkThreadBrainstorm(thread.id, b.id), "Linked")}
          />

          <h2 className="panel-title mb-3 mt-8">Knowledge</h2>
          {pages.length === 0 && <p className="text-sm text-fg-subtle">The pages its tasks write show up here by themselves.</p>}
          <ul className="flex flex-col gap-1.5">
            {pages.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onOpenPage(p.id)}
                  title={p.what}
                  className="flex w-full items-center gap-2 rounded-lg border border-line/[0.07] bg-surface/60 px-3 py-2 text-left transition-colors hover:border-line/[0.14] hover:bg-surface-2"
                >
                  <Icon name="book" size={13} className="shrink-0 text-accent-fg" />
                  <span className="min-w-0 flex-1 truncate text-sm">{p.title}</span>
                  <span className="shrink-0 text-2xs text-fg-faint">{timeAgo(p.updatedAt, now)}</span>
                </button>
              </li>
            ))}
          </ul>

          <NotesSection
            title="Open questions"
            kind="question"
            notes={thread.notes.filter((n) => n.kind === "question")}
            fed={thread.fedNotes.filter((n) => n.kind === "question")}
            onAdd={async (text) => {
              await addThreadNote(thread.id, "question", text);
              await load();
            }}
            onResolve={async (note) => {
              await updateThreadNote(thread.id, note.id, { resolved: !note.resolved });
              await load();
            }}
            onDelete={async (note) => {
              await deleteThreadNote(thread.id, note.id);
              await load();
            }}
            onError={onError}
          />
          <NotesSection
            title="Decisions"
            kind="decision"
            notes={thread.notes.filter((n) => n.kind === "decision")}
            fed={thread.fedNotes.filter((n) => n.kind === "decision")}
            onAdd={async (text) => {
              await addThreadNote(thread.id, "decision", text);
              await load();
            }}
            onDelete={async (note) => {
              await deleteThreadNote(thread.id, note.id);
              await load();
            }}
            onError={onError}
          />
        </aside>
      </div>
    </div>
  );
};

const StopRow = ({
  task,
  first,
  last,
  agents,
  now,
  onOpen,
  onMove,
  onRemove,
}: {
  task: TaskCard;
  first: boolean;
  last: boolean;
  agents: Agent[];
  now: number;
  onOpen: () => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
}) => {
  const working = agents.filter((a) => task.agentIds.includes(a.id) && isLive(a, now));
  return (
    <li className="group relative flex gap-3 pb-4">
      {/* the track between stops */}
      {!last && (
        <span className={`absolute left-[7px] top-4 h-full w-0.5 ${task.status === "done" ? "bg-accent" : "bg-line/15"}`} />
      )}
      <span className="relative z-10 mt-0.5 shrink-0">
        <Stop status={task.status} size={16} live={working.length > 0} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
            <span className={`text-sm font-medium hover:underline ${task.status === "todo" ? "text-fg-muted" : "text-fg"}`}>
              {task.title}
            </span>
            <span className="ml-2 text-2xs text-fg-faint">#{task.id}</span>
          </button>
          <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
            <button type="button" className="btn-icon h-6 w-6" title="Move up" disabled={first} onClick={() => onMove(-1)}>
              <Icon name="arrowUp" size={12} />
            </button>
            <button type="button" className="btn-icon h-6 w-6" title="Move down" disabled={last} onClick={() => onMove(1)}>
              <Icon name="arrowDown" size={12} />
            </button>
            <button type="button" className="btn-icon h-6 w-6 hover:text-st-danger" title="Take off the thread" onClick={onRemove}>
              <Icon name="x" size={12} />
            </button>
          </span>
        </div>
        <p className="mt-0.5 text-2xs text-fg-subtle">
          {[
            task.status === "todo" ? "planned" : TASK_STATUS_LABEL[task.status].toLowerCase(),
            task.activitiesTotal ? `${task.activitiesDone}/${task.activitiesTotal}` : null,
            timeAgo(task.updatedAt, now),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {task.status === "in_progress" && task.currentActivity && (
          <p className="mt-1 flex items-center gap-1.5 text-xs text-fg-muted">
            <span className={`h-1.5 w-1.5 rounded-full bg-st-progress ${working.length ? "animate-breathe" : ""}`} />
            {working.length ? `${working.map((a) => a.name).join(", ")} on ` : ""}
            <span className="truncate">“{task.currentActivity}”</span>
          </p>
        )}
        {task.summary && <p className="mt-1 line-clamp-2 text-xs text-fg-subtle">{task.summary}</p>}
      </div>
    </li>
  );
};

const PlanInput = ({ onAdd }: { onAdd: (title: string) => void }) => {
  const [title, setTitle] = useState("");
  return (
    <form
      className="flex min-w-[240px] flex-1 items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        onAdd(title.trim());
        setTitle("");
      }}
    >
      <Icon name="plus" size={13} className="shrink-0 text-fg-subtle" />
      <input className="field h-8 py-1 text-sm" placeholder="Add a planned task…" value={title} onChange={(e) => setTitle(e.target.value)} />
    </form>
  );
};

const ExistingTaskPicker = ({ tasks, onPick }: { tasks: TaskCard[]; onPick: (task: TaskCard) => void }) => {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = tasks.filter((t) => !q || t.title.toLowerCase().includes(q) || String(t.id) === q).slice(0, 40);
  return (
    <Menu
      align="right"
      trigger={({ toggle }) => (
        <button type="button" className="btn-secondary h-8 text-xs" onClick={toggle}>
          <Icon name="layers" size={13} /> Add an existing task
        </button>
      )}
    >
      {(close) => (
        <div className="w-80">
          <input autoFocus className="field mb-1 h-8 py-1 text-xs" placeholder="Find a task…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="scroll-thin max-h-72 overflow-y-auto">
            {shown.length === 0 ? (
              <p className="px-2 py-2 text-xs text-fg-subtle">No task to add.</p>
            ) : (
              shown.map((t) => (
                <MenuItem
                  key={t.id}
                  onSelect={() => {
                    close();
                    onPick(t);
                  }}
                >
                  <Stop status={t.status} size={11} />
                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                  <span className="shrink-0 text-2xs text-fg-faint">
                    {t.threadTitle ? `on ${t.threadTitle}` : `#${t.id}`}
                  </span>
                </MenuItem>
              ))
            )}
          </div>
        </div>
      )}
    </Menu>
  );
};

const BrainstormLinker = ({
  workspace,
  exclude,
  onPick,
}: {
  workspace?: string;
  exclude: Set<number>;
  onPick: (brainstorm: Brainstorm) => void;
}) => {
  const [items, setItems] = useState<Brainstorm[] | null>(null);
  return (
    <Menu
      trigger={({ toggle }) => (
        <button
          type="button"
          className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-line/15 px-2.5 py-1 text-xs text-fg-subtle transition-colors hover:border-accent/40 hover:text-accent-fg"
          onClick={() => {
            toggle();
            fetchBrainstorms({ workspace })
              .then(setItems)
              .catch(() => setItems([]));
          }}
        >
          <Icon name="brain" size={13} /> Link a brainstorm
        </button>
      )}
    >
      {(close) => {
        const shown = (items ?? []).filter((b) => !exclude.has(b.id));
        return (
          <div className="scroll-thin max-h-72 w-72 overflow-y-auto">
            {items === null ? (
              <div className="skeleton m-1 h-8" />
            ) : shown.length === 0 ? (
              <p className="px-2 py-2 text-xs text-fg-subtle">No other brainstorm.</p>
            ) : (
              shown.map((b) => (
                <MenuItem
                  key={b.id}
                  onSelect={() => {
                    close();
                    onPick(b);
                  }}
                >
                  <Icon name="brain" size={13} className="shrink-0 text-accent-fg" />
                  <span className="min-w-0 flex-1 truncate">{b.title || "Untitled discussion"}</span>
                  <span className="shrink-0 text-2xs text-fg-faint">{b.notes.length} notes</span>
                </MenuItem>
              ))
            )}
          </div>
        );
      }}
    </Menu>
  );
};

const NotesSection = ({
  title,
  kind,
  notes,
  fed,
  onAdd,
  onResolve,
  onDelete,
  onError,
}: {
  title: string;
  kind: ThreadNote["kind"];
  notes: ThreadNote[];
  fed: { id: number; brainstormId: number; text: string }[];
  onAdd: (text: string) => Promise<void>;
  onResolve?: (note: ThreadNote) => Promise<void>;
  onDelete: (note: ThreadNote) => Promise<void>;
  onError: (err: unknown) => void;
}) => {
  const [text, setText] = useState("");
  const [showResolved, setShowResolved] = useState(false);
  const open = notes.filter((n) => !n.resolved);
  const resolved = notes.filter((n) => n.resolved);
  const icon = kind === "question" ? "flag" : "check";
  const tone = kind === "question" ? "text-st-hold" : "text-st-done";
  const run = (fn: () => Promise<void>) => fn().catch(onError);
  return (
    <section className="mt-7">
      <h2 className="panel-title mb-2">{title}</h2>
      <ul className="flex flex-col gap-1">
        {open.map((n) => (
          <li key={n.id} className="group flex items-start gap-2 text-sm text-fg-muted">
            {onResolve ? (
              <button type="button" className={`mt-0.5 shrink-0 ${tone}`} title="Mark as answered" onClick={() => run(() => onResolve(n))}>
                <Icon name={icon} size={13} />
              </button>
            ) : (
              <Icon name={icon} size={13} className={`mt-0.5 shrink-0 ${tone}`} />
            )}
            <span className="min-w-0 flex-1 whitespace-pre-wrap">{n.text}</span>
            <button type="button" className="btn-icon h-5 w-5 opacity-0 group-hover:opacity-100" title="Delete" onClick={() => run(() => onDelete(n))}>
              <Icon name="x" size={11} />
            </button>
          </li>
        ))}
        {fed.map((n) => (
          <li key={`fed-${n.id}`} className="flex items-start gap-2 text-sm text-fg-subtle" title="From a brainstorm that feeds the thread">
            <Icon name={icon} size={13} className={`mt-0.5 shrink-0 opacity-60 ${tone}`} />
            <span className="min-w-0 flex-1">
              {n.text} <span className="text-2xs text-fg-faint">· brainstorm #{n.brainstormId}</span>
            </span>
          </li>
        ))}
        {open.length === 0 && fed.length === 0 && <li className="text-xs text-fg-faint">None.</li>}
      </ul>
      {resolved.length > 0 && (
        <button type="button" className="mt-1 text-2xs text-fg-subtle hover:text-fg-muted" onClick={() => setShowResolved((v) => !v)}>
          {showResolved ? "Hide" : "Show"} {resolved.length} answered
        </button>
      )}
      {showResolved && (
        <ul className="mt-1 flex flex-col gap-1">
          {resolved.map((n) => (
            <li key={n.id} className="flex items-start gap-2 text-sm text-fg-faint line-through">
              <button type="button" className="mt-0.5 shrink-0" title="Reopen" onClick={() => onResolve && run(() => onResolve(n))}>
                <Icon name="check" size={13} />
              </button>
              {n.text}
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          run(async () => {
            await onAdd(text.trim());
            setText("");
          });
        }}
      >
        <input
          className="field h-8 py-1 text-xs"
          placeholder={kind === "question" ? "Add an open question…" : "Add a decision…"}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </form>
    </section>
  );
};

/** Click to edit; Enter (or blur) saves, Escape cancels. */
const InlineEdit = ({
  value,
  onSave,
  placeholder,
  className = "",
  multiline = false,
}: {
  value: string;
  onSave: (value: string) => void;
  placeholder: string;
  className?: string;
  multiline?: boolean;
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const save = () => {
    setEditing(false);
    if (draft.trim() !== value.trim()) onSave(draft.trim());
  };
  const cancel = () => {
    setDraft(value);
    setEditing(false);
  };
  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className={`group block w-full text-left ${className} ${value ? "" : "italic text-fg-faint"}`}
        title="Click to edit"
      >
        <span className="whitespace-pre-wrap">{value || placeholder}</span>
        <Icon name="pencil" size={12} className="ml-1.5 inline text-fg-faint opacity-0 transition-opacity group-hover:opacity-100" />
      </button>
    );
  }
  return multiline ? (
    <textarea
      autoFocus
      className={`field min-h-[90px] ${className}`}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
        if (e.key === "Escape") cancel();
      }}
    />
  ) : (
    <input
      autoFocus
      className={`field ${className}`}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") save();
        if (e.key === "Escape") cancel();
      }}
    />
  );
};
