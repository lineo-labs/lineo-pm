import { useCallback, useEffect, useState } from "react";

import {
  addBrainstormNote,
  deleteBrainstorm,
  fetchBrainstorm,
  fetchBrainstormConversation,
  updateBrainstorm,
} from "../../lib/api";
import { clockTime, isTyping, timeAgo } from "../../lib/format";
import type { Agent, AgentEvent, Brainstorm, NoteKind } from "../../lib/types";
import { Avatar } from "../ui/Avatar";
import { Icon } from "../ui/Icon";
import { Menu, MenuItem } from "../ui/Menu";
import { SessionChips } from "../ui/SessionChip";
import { TaskStatusIcon } from "../ui/StatusIcon";
import { useToast } from "../ui/Toast";
import { NOTE_KINDS, NOTE_STYLE, brainstormTitle, isUrl } from "./notes";

interface BrainstormViewProps {
  brainstormId: number;
  agents: Agent[];
  now: number;
  onBack: () => void;
  onOpenTask: (id: number) => void;
}

const REFRESH_MS = 10000;

/** One discussion: what came out of it (notes, tasks) and the conversation itself. */
export const BrainstormView = ({ brainstormId, agents, now, onBack, onOpenTask }: BrainstormViewProps) => {
  const toast = useToast();
  const [brainstorm, setBrainstorm] = useState<Brainstorm | null>(null);
  const [events, setEvents] = useState<AgentEvent[] | null>(null);
  const [thinking, setThinking] = useState(false);

  const onError = useCallback((err: unknown) => toast(err instanceof Error ? err.message : "API error", "error"), [toast]);

  const load = useCallback(async () => {
    try {
      const [b, conversation] = await Promise.all([
        fetchBrainstorm(brainstormId),
        fetchBrainstormConversation(brainstormId, thinking),
      ]);
      setBrainstorm(b);
      setEvents(conversation);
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
            <button
              type="button"
              className="btn-secondary"
              onClick={() =>
                change({ status: archived ? "open" : "archived" }, archived ? "Restored" : "Archived — agents won't add to it")
              }
            >
              {archived ? "Restore" : "Archive"}
            </button>
            <Menu
              align="right"
              trigger={({ toggle }) => (
                <button type="button" className="btn-icon" onClick={toggle} aria-label="More actions">
                  <Icon name="more" size={16} />
                </button>
              )}
            >
              {(close) => (
                <MenuItem
                  onSelect={async () => {
                    close();
                    if (!confirm(`Delete “${brainstormTitle(brainstorm.title)}” with its notes and conversation? Its tasks stay.`))
                      return;
                    try {
                      await deleteBrainstorm(brainstorm.id);
                      toast("Brainstorm deleted", "success");
                      onBack();
                    } catch (err) {
                      onError(err);
                    }
                  }}
                >
                  <span className="flex items-center gap-2 text-st-danger">
                    <Icon name="trash" size={14} /> Delete brainstorm
                  </span>
                </MenuItem>
              )}
            </Menu>
          </div>
        </div>

        <TitleEditor title={brainstorm.title} onSave={(title) => change({ title: title || null }, "Renamed")} />
        <p className="mt-1 text-2xs text-fg-faint">
          {brainstorm.messages} message{brainstorm.messages === 1 ? "" : "s"} · started {timeAgo(brainstorm.createdAt, now)} ·
          updated {timeAgo(brainstorm.updatedAt, now)}
        </p>
        <SessionChips sessions={brainstorm.sessions} className="mt-2" />
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <section className="scroll-thin min-h-0 overflow-y-auto border-line/[0.06] px-6 py-5 lg:border-r">
          <h2 className="panel-title mb-3">What came out of it</h2>
          {brainstorm.notes.length === 0 && (
            <p className="mb-4 text-sm text-fg-subtle">
              No notes yet. Agents add ideas, decisions, open questions and references as they come up — or add your own.
            </p>
          )}
          {NOTE_KINDS.map((kind) => {
            const notes = brainstorm.notes.filter((n) => n.kind === kind);
            if (!notes.length) return null;
            const style = NOTE_STYLE[kind];
            return (
              <div key={kind} className="mb-5">
                <h3 className={`mb-2 flex items-center gap-1.5 text-xs font-semibold ${style.tone}`}>
                  <Icon name={style.icon} size={13} />
                  {style.label}
                  <span className="font-normal text-fg-faint">{notes.length}</span>
                </h3>
                <ul className="flex flex-col gap-1.5">
                  {notes.map((n) => (
                    <li
                      key={n.id}
                      className="rounded-lg border border-line/[0.07] bg-surface/60 px-3 py-2 text-sm text-fg-muted"
                    >
                      {isUrl(n.text) ? (
                        <a href={n.text.trim()} target="_blank" rel="noreferrer" className="break-all text-accent-fg hover:underline">
                          {n.text}
                        </a>
                      ) : (
                        <span className="whitespace-pre-wrap">{n.text}</span>
                      )}
                      {!n.agentId && <span className="ml-2 text-2xs text-fg-faint">· you</span>}
                    </li>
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
              <span className="whitespace-pre-wrap">{text}</span>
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
              className={`max-w-[92%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${
                mine ? "rounded-tr-md bg-accent text-white" : "rounded-tl-md border border-line/[0.08] bg-surface-2 text-fg"
              }`}
            >
              {text}
            </div>
          </li>
        );
      })}
    </ol>
  );
};
