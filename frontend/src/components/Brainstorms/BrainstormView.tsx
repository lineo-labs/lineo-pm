import { useCallback, useEffect, useState } from "react";

import {
  addBrainstormNote,
  deleteBrainstorm,
  deleteBrainstormNote,
  fetchBrainstorm,
  fetchBrainstormConversation,
  fetchBrainstormThreads,
  threadFromBrainstorm,
  updateBrainstorm,
  updateBrainstormNote,
} from "../../lib/api";
import { clockTime, isTyping, timeAgo } from "../../lib/format";
import type { Agent, AgentEvent, Brainstorm, BrainstormNote, NoteKind, Thread } from "../../lib/types";
import { Avatar } from "../ui/Avatar";
import { Icon } from "../ui/Icon";
import { Markdown } from "../ui/Markdown";
import { Modal } from "../ui/Modal";
import { SessionChips } from "../ui/SessionChip";
import { TaskStatusIcon } from "../ui/StatusIcon";
import { useToast } from "../ui/Toast";
import { TokenChip } from "../ui/TokenChip";
import { NOTE_KINDS, NOTE_STYLE, brainstormTitle, isUrl } from "./notes";

interface BrainstormViewProps {
  brainstormId: number;
  agents: Agent[];
  now: number;
  onBack: () => void;
  onOpenTask: (id: number) => void;
  onOpenThread: (id: number) => void;
}

const REFRESH_MS = 10000;

/** One discussion: what came out of it (notes, tasks) and the conversation itself. */
export const BrainstormView = ({ brainstormId, agents, now, onBack, onOpenTask, onOpenThread }: BrainstormViewProps) => {
  const toast = useToast();
  const [brainstorm, setBrainstorm] = useState<Brainstorm | null>(null);
  const [events, setEvents] = useState<AgentEvent[] | null>(null);
  const [thinking, setThinking] = useState(false);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [turning, setTurning] = useState(false);

  const onError = useCallback((err: unknown) => toast(err instanceof Error ? err.message : "API error", "error"), [toast]);

  const load = useCallback(async () => {
    try {
      const [b, conversation, feeds] = await Promise.all([
        fetchBrainstorm(brainstormId),
        fetchBrainstormConversation(brainstormId, thinking),
        fetchBrainstormThreads(brainstormId),
      ]);
      setBrainstorm(b);
      setEvents(conversation);
      setThreads(feeds);
    } catch (err) {
      onError(err);
    }
  }, [brainstormId, thinking, onError]);

  useEffect(() => {
    load();
    const id = window.setInterval(load, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [load]);

  useEffect(() => {
    if (brainstorm) document.title = `${brainstormTitle(brainstorm.title)} · Lineo`;
  }, [brainstorm]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isTyping(e) && e.key === "Escape") onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  if (!brainstorm) {
    return (
      <div className="flex flex-col gap-3 p-6">
        <div className="skeleton h-4 w-40" />
        <div className="skeleton h-7 w-80" />
        <div className="skeleton h-40 w-full max-w-3xl" />
      </div>
    );
  }

  const change = async (changes: Parameters<typeof updateBrainstorm>[1], message: string) => {
    try {
      setBrainstorm(await updateBrainstorm(brainstorm.id, changes));
      toast(message, "success");
    } catch (err) {
      onError(err);
    }
  };
  const archived = brainstorm.status === "archived";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-b border-line/[0.06] px-6 pb-4 pt-4">
        <div className="flex items-center gap-3">
          <nav className="flex min-w-0 items-center gap-2 text-sm">
            <button type="button" onClick={onBack} className="text-fg-subtle transition-colors hover:text-fg">
              Brainstorms
            </button>
            {brainstorm.workspace && (
              <>
                <Icon name="chevronRight" size={13} className="text-fg-faint" />
                <span className="text-fg-subtle">{brainstorm.workspace}</span>
              </>
            )}
          </nav>
          <span
            className={`rounded-full px-2 py-0.5 text-2xs font-medium ${
              archived ? "bg-line/[0.06] text-fg-subtle" : "bg-accent/15 text-accent-fg"
            }`}
          >
            {archived ? "Archived" : "Open"}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" className="btn-secondary" onClick={() => setTurning(true)}>
              <Icon name="thread" size={13} /> Turn into a thread
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() =>
                change({ status: archived ? "open" : "archived" }, archived ? "Restored" : "Archived — agents won't add to it")
              }
            >
              {archived ? "Restore" : "Archive"}
            </button>
            <button
              type="button"
              className="btn-secondary hover:border-st-danger/40 hover:text-st-danger"
              title="Delete the brainstorm with its notes and conversation (its tasks stay)"
              onClick={async () => {
                if (!confirm(`Delete “${brainstormTitle(brainstorm.title)}” with its notes and conversation? Its tasks stay.`)) return;
                try {
                  await deleteBrainstorm(brainstorm.id);
                  toast("Brainstorm deleted", "success");
                  onBack();
                } catch (err) {
                  onError(err);
                }
              }}
            >
              <Icon name="trash" size={13} /> Delete
            </button>
          </div>
        </div>

        <TitleEditor title={brainstorm.title} onSave={(title) => change({ title: title || null }, "Renamed")} />
        <p className="mt-1 text-2xs text-fg-faint">
          {brainstorm.messages} message{brainstorm.messages === 1 ? "" : "s"} · started {timeAgo(brainstorm.createdAt, now)} ·
          updated {timeAgo(brainstorm.updatedAt, now)} ·{" "}
          {brainstorm.distilledAt ? (
            <span title="The agent distills the discussion when it stops after several exchanges, changes topic or starts a task from it">
              distilled {timeAgo(brainstorm.distilledAt, now)}
              {brainstorm.undistilled > 0 && (
                <span className="text-st-hold">
                  {" "}
                  · {brainstorm.undistilled} new message{brainstorm.undistilled === 1 ? "" : "s"} since
                </span>
              )}
            </span>
          ) : (
            <span className={brainstorm.undistilled ? "text-st-hold" : ""}>not distilled yet</span>
          )}
          {brainstorm.tokens && (
            <>
              {" "}
              <TokenChip tokens={brainstorm.tokens} showLineo />
            </>
          )}
        </p>
        <SessionChips sessions={brainstorm.sessions} className="mt-2" />
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <section className="scroll-thin min-h-0 overflow-y-auto border-line/[0.06] px-6 py-5 lg:border-r">
          <SummaryCard
            summary={brainstorm.summary}
            onSave={(summary) => change({ summary: summary || null }, "Saved")}
          />
          <h2 className="panel-title mb-3">What came out of it</h2>
          {brainstorm.notes.length === 0 && (
            <p className="mb-4 text-sm text-fg-subtle">
              No notes yet. Agents add ideas, decisions, open questions and references as they come up — or add your own.
            </p>
          )}
          {NOTE_KINDS.map((kind) => {
            // live notes first; answered questions and superseded ideas stay, faded, at the end
            const notes = brainstorm.notes
              .filter((n) => n.kind === kind)
              .sort((a, b) => Number(a.resolved || a.superseded) - Number(b.resolved || b.superseded));
            if (!notes.length) return null;
            const style = NOTE_STYLE[kind];
            const live = notes.filter((n) => !n.resolved && !n.superseded).length;
            return (
              <div key={kind} className="mb-5">
                <h3 className={`mb-2 flex items-center gap-1.5 text-xs font-semibold ${style.tone}`}>
                  <Icon name={style.icon} size={13} />
                  {style.label}
                  <span className="font-normal text-fg-faint">{live}</span>
                </h3>
                <ul className="flex flex-col gap-1.5">
                  {notes.map((n) => (
                    <NoteItem
                      key={n.id}
                      note={n}
                      onChange={async (changes) => {
                        try {
                          await updateBrainstormNote(brainstorm.id, n.id, changes);
                          await load();
                        } catch (err) {
                          onError(err);
                        }
                      }}
                      onDelete={async () => {
                        try {
                          await deleteBrainstormNote(brainstorm.id, n.id);
                          await load();
                        } catch (err) {
                          onError(err);
                        }
                      }}
                    />
                  ))}
                </ul>
              </div>
            );
          })}

          <NoteComposer
            onAdd={async (kind, text) => {
              try {
                await addBrainstormNote(brainstorm.id, kind, text);
                await load();
                return true;
              } catch (err) {
                onError(err);
                return false;
              }
            }}
          />

          {threads.length > 0 && (
            <>
              <h2 className="panel-title mb-3 mt-8">Threads it feeds</h2>
              <ul className="flex flex-col gap-1.5">
                {threads.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => onOpenThread(t.id)}
                      className="flex w-full items-center gap-2 rounded-lg border border-line/[0.07] bg-surface/60 px-3 py-2 text-left text-sm transition-colors hover:border-line/[0.14] hover:bg-surface-2"
                    >
                      <Icon name="thread" size={14} className="text-accent-fg" />
                      <span className="min-w-0 flex-1 truncate">{t.title}</span>
                      <span className="text-2xs text-fg-faint">{t.stops.length} stops · {t.status}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          <h2 className="panel-title mb-3 mt-8">Work that came out of it</h2>
          {brainstorm.tasks.length === 0 ? (
            <p className="text-sm text-fg-subtle">
              Nothing yet. When an idea turns into a task, the task links back here.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {brainstorm.tasks.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onOpenTask(t.id)}
                    className="flex w-full items-center gap-2 rounded-lg border border-line/[0.07] bg-surface/60 px-3 py-2 text-left text-sm transition-colors hover:border-line/[0.14] hover:bg-surface-2"
                  >
                    <TaskStatusIcon status={t.status} size={14} />
                    <span className="min-w-0 flex-1 truncate">{t.title}</span>
                    <span className="text-2xs text-fg-faint">#{t.id}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="scroll-thin min-h-0 overflow-y-auto px-6 py-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="panel-title">Conversation</h2>
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-subtle">
              <input type="checkbox" checked={thinking} onChange={(e) => setThinking(e.target.checked)} className="accent-accent" />
              Show reasoning
            </label>
          </div>
          <Conversation events={events} agents={agents} />
        </section>
      </div>
      <Modal
        open={turning}
        onClose={() => setTurning(false)}
        title="Turn into a thread"
        description="A line of work out of this discussion: the ideas you pick become planned tasks, its open questions and decisions move to the thread, and the tasks that already came out of it join the line."
        width={580}
      >
        <TurnIntoThread
          brainstorm={brainstorm}
          onCreate={async (title, goal, ideaIds) => {
            try {
              const thread = await threadFromBrainstorm(brainstorm.id, { title, goal: goal || undefined, idea_ids: ideaIds });
              setTurning(false);
              toast(`Thread “${thread.title}” started`, "success");
              onOpenThread(thread.id);
            } catch (err) {
              onError(err);
            }
          }}
        />
      </Modal>
    </div>
  );
};

const TitleEditor = ({ title, onSave }: { title?: string; onSave: (title: string) => void }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title ?? "");
  useEffect(() => setDraft(title ?? ""), [title]);

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="group mt-2 flex max-w-full items-center gap-2 text-left"
        title="Rename"
      >
        <h1 className={`truncate text-xl font-semibold tracking-tight ${title ? "" : "italic text-fg-muted"}`}>
          {brainstormTitle(title)}
        </h1>
        <Icon name="pencil" size={13} className="shrink-0 text-fg-faint opacity-0 transition-opacity group-hover:opacity-100" />
      </button>
    );
  }
  const save = () => {
    setEditing(false);
    if (draft.trim() !== (title ?? "")) onSave(draft.trim());
  };
  return (
    <input
      autoFocus
      className="field mt-2 max-w-2xl text-lg font-semibold"
      value={draft}
      placeholder="What is this discussion about?"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") save();
        if (e.key === "Escape") {
          setDraft(title ?? "");
          setEditing(false);
        }
      }}
    />
  );
};

const NoteComposer = ({ onAdd }: { onAdd: (kind: NoteKind, text: string) => Promise<boolean> }) => {
  const [kind, setKind] = useState<NoteKind>("idea");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    if (await onAdd(kind, text.trim())) setText("");
    setSaving(false);
  };

  return (
    <div className="rounded-xl border border-line/[0.07] bg-surface/40 p-3">
      <div className="mb-2 inline-flex rounded-lg border border-line/10 bg-surface-2 p-0.5">
        {NOTE_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors ${
              kind === k ? "bg-surface-3 text-fg shadow-card" : "text-fg-subtle hover:text-fg-muted"
            }`}
          >
            <Icon name={NOTE_STYLE[k].icon} size={11} className={NOTE_STYLE[k].tone} />
            {NOTE_STYLE[k].one}
          </button>
        ))}
      </div>
      <div className="flex items-end gap-2">
        <textarea
          className="field min-h-[38px] resize-y"
          rows={1}
          placeholder={`Add ${NOTE_STYLE[kind].one.toLowerCase()}…`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button type="button" className="btn-primary" disabled={!text.trim() || saving} onClick={submit}>
          Add
        </button>
      </div>
    </div>
  );
};

const Conversation = ({ events, agents }: { events: AgentEvent[] | null; agents: Agent[] }) => {
  if (events === null) {
    return (
      <div className="flex flex-col gap-3">
        <div className="skeleton h-12 w-2/3 self-end" />
        <div className="skeleton h-20 w-3/4" />
      </div>
    );
  }
  if (events.length === 0) return <p className="text-sm text-fg-subtle">No conversation recorded.</p>;
  const byId = new Map(agents.map((a) => [a.id, a]));
  return (
    <ol className="flex flex-col">
      {events.map((event) => {
        const mine = event.type === "prompt";
        const agent = event.agentId != null ? byId.get(event.agentId) : undefined;
        const text = String(event.payload.prompt ?? event.payload.text ?? event.summary);
        if (event.type === "thinking") {
          return (
            <li key={event.id} className="mt-3 border-l-2 border-line/10 pl-3 text-xs italic text-fg-subtle first:mt-0">
              <Markdown text={text} />
            </li>
          );
        }
        return (
          <li key={event.id} className={`mt-3 flex flex-col first:mt-0 ${mine ? "items-end" : "items-start"}`}>
            <div className={`mb-1 flex items-center gap-1.5 text-2xs text-fg-subtle ${mine ? "flex-row-reverse" : ""}`}>
              {mine ? <Avatar human size={16} /> : <Avatar agent={agent} size={16} />}
              <span className="font-medium text-fg-muted">{mine ? "You" : agent?.name ?? "agent"}</span>
              <span className="text-fg-faint">{clockTime(event.ts)}</span>
            </div>
            <div
              className={`max-w-[92%] break-words rounded-2xl px-3 py-2 text-sm ${
                mine ? "whitespace-pre-wrap rounded-tr-md bg-accent text-white" : "rounded-tl-md border border-line/[0.08] bg-surface-2 text-fg"
              }`}
            >
              {mine ? text : <Markdown text={text} />}
            </div>
          </li>
        );
      })}
    </ol>
  );
};

const TurnIntoThread = ({
  brainstorm,
  onCreate,
}: {
  brainstorm: Brainstorm;
  onCreate: (title: string, goal: string, ideaIds: number[]) => void;
}) => {
  const ideas = brainstorm.notes.filter((n) => n.kind === "idea");
  const [title, setTitle] = useState(brainstorm.title ?? "");
  const [goal, setGoal] = useState("");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const toggle = (id: number) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) onCreate(title.trim(), goal.trim(), [...picked]);
      }}
    >
      <label className="flex flex-col gap-1 text-xs text-fg-muted">
        Title
        <input autoFocus className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-fg-muted">
        Goal — what does “finished” mean?
        <input className="field" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="optional" />
      </label>
      <div>
        <p className="mb-1.5 text-xs text-fg-muted">Ideas that become planned tasks</p>
        {ideas.length === 0 ? (
          <p className="text-xs text-fg-subtle">No ideas noted in this brainstorm.</p>
        ) : (
          <ul className="scroll-thin flex max-h-56 flex-col gap-1 overflow-y-auto">
            {ideas.map((n) => (
              <li key={n.id}>
                <label className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-sm text-fg-muted hover:bg-line/[0.04]">
                  <input type="checkbox" className="mt-1 accent-accent" checked={picked.has(n.id)} onChange={() => toggle(n.id)} />
                  <span>{n.text}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={!title.trim()}>
          Start thread{picked.size ? ` with ${picked.size} planned task${picked.size === 1 ? "" : "s"}` : ""}
        </button>
      </div>
    </form>
  );
};

/** Where the discussion is: written by the agent when it distills, editable. */
const SummaryCard = ({ summary, onSave }: { summary?: string; onSave: (summary: string) => void }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(summary ?? "");
  useEffect(() => setDraft(summary ?? ""), [summary]);
  const save = () => {
    setEditing(false);
    if (draft.trim() !== (summary ?? "")) onSave(draft.trim());
  };
  return (
    <div className="mb-6 rounded-xl border border-line/[0.07] bg-surface/60 p-4">
      <h2 className="panel-title mb-2">Where the discussion is</h2>
      {editing ? (
        <textarea
          autoFocus
          className="field min-h-[80px] text-sm"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
            if (e.key === "Escape") {
              setDraft(summary ?? "");
              setEditing(false);
            }
          }}
        />
      ) : (
        <div
          onClick={() => window.getSelection()?.isCollapsed !== false && setEditing(true)}
          className={`group flex cursor-text items-start gap-2 text-sm ${summary ? "text-fg-muted" : "italic text-fg-faint"}`}
          title="Click to edit"
        >
          <div className="min-w-0 flex-1">
            <Markdown text={summary || "Not distilled yet — the agent writes it when it distills the discussion."} />
          </div>
          <button
            type="button"
            aria-label="Edit where the discussion is"
            className="btn-icon h-6 w-6 shrink-0 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
            onClick={() => setEditing(true)}
          >
            <Icon name="pencil" size={12} />
          </button>
        </div>
      )}
    </div>
  );
};

const NoteItem = ({
  note,
  onChange,
  onDelete,
}: {
  note: BrainstormNote;
  onChange: (changes: { resolved?: boolean; superseded?: boolean }) => void;
  onDelete: () => void;
}) => {
  const closed = note.resolved || note.superseded;
  return (
    <li
      className={`group flex items-start gap-2 rounded-lg border border-line/[0.07] px-3 py-2 text-sm ${
        closed ? "bg-transparent text-fg-faint" : "bg-surface/60 text-fg-muted"
      }`}
    >
      <span className={`min-w-0 flex-1 ${closed ? "line-through decoration-fg-faint/60" : ""}`}>
        {isUrl(note.text) ? (
          <a href={note.text.trim()} target="_blank" rel="noreferrer" className="break-all text-accent-fg hover:underline">
            {note.text}
          </a>
        ) : (
          <Markdown text={note.text} />
        )}
        {!note.agentId && <span className="ml-2 text-2xs text-fg-faint no-underline">· you</span>}
      </span>
      {note.resolved && <span className="shrink-0 text-2xs text-st-done">answered</span>}
      {note.superseded && <span className="shrink-0 text-2xs text-fg-subtle">superseded</span>}
      <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
        {note.kind === "question" && (
          <button
            type="button"
            className="btn-icon h-6 w-6"
            title={note.resolved ? "Reopen the question" : "Mark as answered"}
            onClick={() => onChange({ resolved: !note.resolved })}
          >
            <Icon name="check" size={12} />
          </button>
        )}
        {note.kind === "idea" && (
          <button
            type="button"
            className="btn-icon h-6 w-6"
            title={note.superseded ? "Restore the idea" : "Mark as superseded"}
            onClick={() => onChange({ superseded: !note.superseded })}
          >
            <Icon name={note.superseded ? "play" : "x"} size={12} />
          </button>
        )}
        <button type="button" className="btn-icon h-6 w-6 hover:text-st-danger" title="Delete" onClick={onDelete}>
          <Icon name="trash" size={12} />
        </button>
      </span>
    </li>
  );
};

