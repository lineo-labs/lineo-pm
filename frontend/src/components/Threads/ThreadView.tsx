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
import { formatSeconds, isLive, isTyping, timeAgo } from "../../lib/format";
import type { Agent, Brainstorm, KnowledgePage, TaskCard, ThreadDetail, ThreadNote, ThreadStatus } from "../../lib/types";
import { Icon } from "../ui/Icon";
import { Menu, MenuItem } from "../ui/Menu";
import { useToast } from "../ui/Toast";
import { TokenChip } from "../ui/TokenChip";
import { Crumbs } from "../ui/Crumbs";
import { InlineCode } from "../ui/InlineCode";
import { StateLabel } from "../ui/StateLabel";
import { Stop, THREAD_STATUS_LABEL, THREAD_STATUS_TONE, countsText } from "./line";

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
/** Finished tasks shown before asking for the rest. */
const PAST_SHOWN = 5;

/** One line of work: goal, where we are, its stops, and what feeds it. */
export const ThreadView = ({ threadId, boardTasks, agents, now, onBack, onOpenTask, onOpenBrainstorm, onOpenPage }: ThreadViewProps) => {
  const toast = useToast();
  const [thread, setThread] = useState<ThreadDetail | null>(null);
  const [pages, setPages] = useState<KnowledgePage[]>([]);
  const [allPast, setAllPast] = useState(false);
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
      <div className="page page-wide flex flex-col gap-3">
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
  const agentName = (id?: number) => (id != null ? (agents.find((a) => a.id === id)?.name ?? "an agent") : "you");
  const setStatus = (status: ThreadStatus, message: string) => apply(() => updateThread(thread.id, { status }), message);
  const onLine = new Set(thread.tasks.map((t) => t.id));

  // what is open first, in the order it will be done; then what was done, the latest first
  const open = thread.tasks.filter((t) => t.status !== "done" && t.status !== "cancelled");
  const past = thread.tasks.filter((t) => t.status === "done" || t.status === "cancelled").reverse();
  const shown = [...open, ...(allPast ? past : past.slice(0, PAST_SHOWN))];
  const firstDone = shown.findIndex((t) => t.status !== "todo" && t.status !== "cancelled");
  const move = (task: TaskCard, neighbour: TaskCard) => {
    const ids = thread.tasks.map((t) => t.id);
    const [i, j] = [ids.indexOf(task.id), ids.indexOf(neighbour.id)];
    [ids[i], ids[j]] = [ids[j], ids[i]];
    apply(() => reorderThread(thread.id, ids));
  };
  const current = pages.filter((p) => !p.outdated);
  const seconds = thread.tasks.reduce((sum, t) => sum + t.workSeconds, 0);

  return (
    <div className="page page-wide">
      <Crumbs path={[{ label: "Home", onOpen: onBack }, ...(thread.workspace ? [{ label: thread.workspace }] : [])]}>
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
              <Icon name="more" size={17} strokeWidth={2.5} />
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
      </Crumbs>

      <StateLabel tone={THREAD_STATUS_TONE[thread.status]}>{THREAD_STATUS_LABEL[thread.status]}</StateLabel>
      <h1 className="mt-1.5">
        <InlineEdit
          value={thread.title}
          className="page-title"
          placeholder="Thread title"
          onSave={(title) => title && apply(() => updateThread(thread.id, { title }), "Renamed")}
        />
      </h1>
      <InlineEdit
        value={thread.goal ?? ""}
        multiline
        className="lead mt-3"
        placeholder="The goal: what does “finished” mean?"
        onSave={(goal) => apply(() => updateThread(thread.id, { goal: goal || null }), "Goal saved")}
      />

      <div className="mt-10 grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_288px]">
        <div className="min-w-0">
          <section>
            <h2 className="panel-title mb-1">What's missing</h2>
            <InlineEdit
              value={thread.missing ?? ""}
              multiline
              className="max-w-[62ch] text-[17px] leading-7"
              placeholder="Nothing written yet. Say what is left, most important first: new sessions read it."
              onSave={(missing) => apply(() => updateThread(thread.id, { missing: missing || null }), "Saved")}
            />
          </section>

          <section className="mt-12">
            <div className="mb-5 flex items-baseline gap-3">
              <h2 className="font-semibold">The line</h2>
              <span className="text-xs tabular-nums text-fg-subtle">{countsText(thread.stops)}</span>
            </div>
            {thread.tasks.length === 0 && <p className="mb-3 text-fg-muted">No tasks yet: plan one, or add an existing one.</p>}
            <ol>
              {shown.map((task, index) => {
                const group = open.includes(task) ? open : past;
                const at = group.indexOf(task);
                return (
                  <StopRow
                    key={task.id}
                    task={task}
                    through={firstDone >= 0 && index >= firstDone}
                    agents={agents}
                    now={now}
                    onOpen={() => onOpenTask(task.id)}
                    onUp={at > 0 ? () => move(task, group[at - 1]) : undefined}
                    onDown={at < group.length - 1 ? () => move(task, group[at + 1]) : undefined}
                    onRemove={() =>
                      confirm(`Take “${task.title}” off the thread? It stays on the board.`) &&
                      apply(() => removeThreadTask(thread.id, task.id), "Taken off the thread")
                    }
                  />
                );
              })}
            </ol>
            {past.length > PAST_SHOWN && (
              <button type="button" className="btn-secondary mt-1" onClick={() => setAllPast((v) => !v)}>
                {allPast ? "Show only the latest" : `Show ${past.length - PAST_SHOWN} earlier task${past.length - PAST_SHOWN === 1 ? "" : "s"}`}
              </button>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <PlanInput onAdd={(title) => apply(() => planThreadTask(thread.id, title), "Planned")} />
              <ExistingTaskPicker
                tasks={boardTasks.filter((t) => !onLine.has(t.id) && (!thread.workspace || t.workspace === thread.workspace))}
                onPick={(task) => apply(() => addThreadTask(thread.id, task.id), `“${task.title}” is on the line`)}
              />
            </div>
          </section>

          <section className="mt-12">
            <h2 className="mb-2 font-semibold">Where we are</h2>
            <InlineEdit
              value={thread.summary ?? ""}
              multiline
              className="max-w-[68ch] text-fg-muted"
              placeholder="Nothing yet. Agents write it when they finish a task of the thread."
              onSave={(summary) => apply(() => updateThread(thread.id, { summary: summary || null }), "Saved")}
            />
            {thread.summary && thread.summaryUpdatedAt && (
              <p className="mt-2 text-xs text-fg-subtle">
                Written by {agentName(thread.summaryByAgentId)}, {timeAgo(thread.summaryUpdatedAt, now)}
              </p>
            )}
          </section>
        </div>

        <aside className="flex min-w-0 flex-col gap-9">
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
          <section>
            <h2 className="panel-title mb-1.5">What the project knows about it</h2>
            {current.length === 0 && <p className="text-sm text-fg-subtle">The pages its tasks write show up here.</p>}
            {current.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onOpenPage(p.id)}
                title={p.what}
                className="block w-full py-1 text-left text-sm text-fg-muted transition-colors hover:text-fg"
              >
                {p.title}
              </button>
            ))}
          </section>
          <section>
            <h2 className="panel-title mb-1.5">Where it came from</h2>
            {thread.fedBy.map((b) => (
              <div key={b.id} className="group flex items-start gap-1">
                <button
                  type="button"
                  onClick={() => onOpenBrainstorm(b.id)}
                  className="min-w-0 flex-1 py-1 text-left text-sm text-fg-muted transition-colors hover:text-fg"
                >
                  {b.title || "Untitled discussion"}
                </button>
                <button
                  type="button"
                  className="btn-icon on-hover"
                  title="Unlink"
                  aria-label={`Unlink ${b.title || "the discussion"}`}
                  onClick={() => apply(() => unlinkThreadBrainstorm(thread.id, b.id), "Unlinked")}
                >
                  <Icon name="x" size={13} />
                </button>
              </div>
            ))}
            <BrainstormLinker
              workspace={thread.workspace}
              exclude={new Set(thread.fedBy.map((b) => b.id))}
              onPick={(b) => apply(() => linkThreadBrainstorm(thread.id, b.id), "Linked")}
            />
          </section>
          {(seconds > 0 || thread.tokens) && (
            <section>
              <h2 className="panel-title mb-1.5">Cost</h2>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-muted">
                {seconds > 0 && <span>{formatSeconds(seconds)} of work</span>}
                <TokenChip tokens={thread.tokens} showLineo />
              </p>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
};

const StopRow = ({
  task,
  through,
  agents,
  now,
  onOpen,
  onUp,
  onDown,
  onRemove,
}: {
  task: TaskCard;
  /** The line has already gone past here. */
  through: boolean;
  agents: Agent[];
  now: number;
  onOpen: () => void;
  onUp?: () => void;
  onDown?: () => void;
  onRemove: () => void;
}) => {
  const running = task.status === "in_progress" || task.status === "paused";
  const live = task.status === "in_progress" && agents.some((a) => task.agentIds.includes(a.id) && isLive(a, now));
  const note = task.blockedActivity && !task.currentActivity ? task.blockedActivity.title : running ? task.currentActivity : undefined;
  const more = task.summary || task.description;
  return (
    <li
      className="line-step group relative pb-6 pl-[46px]"
      data-on={running || task.status === "done" || undefined}
      data-through={through || undefined}
    >
      <span className="absolute left-[25px] top-[6px] z-10 flex h-3 w-3 items-center justify-center">
        <Stop status={task.status} size={running ? 17 : 12} live={live} />
      </span>
      <div className="flex items-start gap-2">
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
          <span className={`font-medium underline-offset-4 hover:underline ${task.status === "cancelled" ? "text-fg-subtle" : ""}`}>
            {task.title}
          </span>
        </button>
        <span className="on-hover flex shrink-0 items-center rounded-md bg-canvas [@media(hover:hover)]:absolute [@media(hover:hover)]:right-0 [@media(hover:hover)]:top-0">
          <button type="button" className="btn-icon disabled:opacity-30" title="Move up" aria-label="Move up" disabled={!onUp} onClick={onUp}>
            <Icon name="arrowUp" size={13} />
          </button>
          <button type="button" className="btn-icon disabled:opacity-30" title="Move down" aria-label="Move down" disabled={!onDown} onClick={onDown}>
            <Icon name="arrowDown" size={13} />
          </button>
          <button
            type="button"
            className="btn-icon hover:text-st-danger"
            title="Take off the thread"
            aria-label="Take off the thread"
            onClick={onRemove}
          >
            <Icon name="x" size={13} />
          </button>
        </span>
      </div>
      {note && (
        <p className={task.blockedActivity && !task.currentActivity ? "text-sm text-st-blocked" : "text-sm text-fg-muted"}>
          {task.blockedActivity && !task.currentActivity ? "Blocked: " : task.status === "paused" ? "Paused: " : "Now: "}
          {note}
        </p>
      )}
      {more && (
        <p className="mt-0.5 line-clamp-2 max-w-[68ch] text-sm text-fg-muted">
          <InlineCode text={more} />
        </p>
      )}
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
      <input className="field" aria-label="Plan a task" placeholder="Plan a task" value={title} onChange={(e) => setTitle(e.target.value)} />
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
        <button type="button" className="btn-secondary h-9" onClick={toggle}>
          Add an existing task
        </button>
      )}
    >
      {(close) => (
        <div className="w-80">
          <input
            autoFocus
            className="field mb-1 h-8 py-1 text-xs"
            placeholder="Find a task…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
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
                  <span className="shrink-0 text-2xs text-fg-faint">{t.threadTitle ? `on ${t.threadTitle}` : `#${t.id}`}</span>
                </MenuItem>
              ))
            )}
          </div>
        </div>
      )}
    </Menu>
  );
};

const BrainstormLinker = ({ workspace, exclude, onPick }: { workspace?: string; exclude: Set<number>; onPick: (brainstorm: Brainstorm) => void }) => {
  const [items, setItems] = useState<Brainstorm[] | null>(null);
  return (
    <Menu
      trigger={({ toggle }) => (
        <button
          type="button"
          className="py-1 text-sm text-fg-subtle transition-colors hover:text-fg"
          onClick={() => {
            toggle();
            fetchBrainstorms({ workspace })
              .then(setItems)
              .catch(() => setItems([]));
          }}
        >
          Link a discussion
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
  // a note copied from the discussion is already in the list
  const plain = (t: string) =>
    t
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const own = new Set(notes.map((n) => plain(n.text)));
  const others = fed.filter((n) => !own.has(plain(n.text)));
  const resolved = notes.filter((n) => n.resolved);
  const icon = kind === "question" ? "question" : "check";
  const tone = kind === "question" ? "text-st-hold" : "text-st-done";
  const run = (fn: () => Promise<void>) => fn().catch(onError);
  return (
    <section>
      <h2 className="panel-title mb-2">{title}</h2>
      <ul className="flex flex-col gap-2">
        {open.map((n) => (
          <li key={n.id} className="group flex items-start gap-2 text-sm text-fg-muted">
            {onResolve ? (
              <button
                type="button"
                className={`mt-[3px] shrink-0 ${tone}`}
                title="Mark as answered"
                aria-label="Mark as answered"
                onClick={() => run(() => onResolve(n))}
              >
                <Icon name={icon} size={15} />
              </button>
            ) : null}
            <span className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${kind === "question" ? "text-fg" : ""}`}>
              <InlineCode text={n.text} />
            </span>
            <button type="button" className="btn-icon on-hover h-6 w-6" title="Delete" aria-label="Delete" onClick={() => run(() => onDelete(n))}>
              <Icon name="x" size={11} />
            </button>
          </li>
        ))}
        {others.map((n) => (
          <li key={`fed-${n.id}`} className="flex items-start gap-2 text-sm text-fg-subtle" title="From a brainstorm that feeds the thread">
            <Icon name={icon} size={13} className={`mt-1 shrink-0 ${tone}`} />
            <span className="min-w-0 flex-1">
              {n.text} <span className="text-2xs text-fg-faint">from a discussion</span>
            </span>
          </li>
        ))}
        {open.length === 0 && others.length === 0 && <li className="text-xs text-fg-faint">None.</li>}
      </ul>
      {resolved.length > 0 && (
        <button type="button" className="mt-1 text-2xs text-fg-subtle hover:text-fg-muted" onClick={() => setShowResolved((v) => !v)}>
          {showResolved ? "Hide" : "Show"} {resolved.length} answered
        </button>
      )}
      {showResolved && (
        <ul className="mt-1 flex flex-col gap-1">
          {resolved.map((n) => (
            <li key={n.id} className="flex items-start gap-2 text-sm text-fg-faint ">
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
          className="field"
          aria-label={kind === "question" ? "Add an open question" : "Add a decision"}
          placeholder={kind === "question" ? "Add an open question" : "Add a decision, with its why"}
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
        className={`group block w-full text-left ${className} ${value ? "" : "!text-fg-subtle"}`}
        title="Click to edit"
      >
        <span className="whitespace-pre-wrap break-words">{value ? <InlineCode text={value} /> : placeholder}</span>
        <Icon name="pencil" size={12} className="ml-1.5 inline text-fg-faint on-hover" />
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
