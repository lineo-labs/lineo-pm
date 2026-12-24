import { useEffect, useState } from "react";

import { createThread, fetchThreads, updateThread } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import type { Thread } from "../../lib/types";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { useToast } from "../ui/Toast";
import { TokenChip } from "../ui/TokenChip";
import { MiniLine, THREAD_STATUS_LABEL, THREAD_STATUS_TONE, lineCounts } from "./line";

interface ThreadListProps {
  workspace?: string;
  now: number;
  onOpen: (id: number) => void;
}

const FILTERS: { label: string; status: string }[] = [
  { label: "Active", status: "active,paused" },
  { label: "Done", status: "done,dropped" },
  { label: "All", status: "" },
];
const REFRESH_MS = 15000;

/** Lines of work toward a goal, each drawn as its line of stops. */
export const ThreadList = ({ workspace, now, onOpen }: ThreadListProps) => {
  const toast = useToast();
  const [filter, setFilter] = useState(FILTERS[0].status);
  const [items, setItems] = useState<Thread[] | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchThreads({ workspace, status: filter || undefined })
        .then((data) => !cancelled && setItems(data))
        .catch((err) => {
          if (cancelled) return;
          toast(err instanceof Error ? err.message : "API error", "error");
          setItems((prev) => prev ?? []);
        });
    load();
    const id = window.setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [workspace, filter, toast]);

  useEffect(() => {
    document.title = "Threads · Lineo";
  }, []);

  /** Mark a thread done from its card, without opening it. */
  const close = async (thread: Thread) => {
    try {
      await updateThread(thread.id, { status: "done" });
      setItems((prev) =>
        (prev ?? []).flatMap((t) =>
          t.id !== thread.id ? [t] : filter && !filter.split(",").includes("done") ? [] : [{ ...t, status: "done" as const }],
        ),
      );
      toast(`“${thread.title}” done`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "API error", "error");
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line/[0.06] px-6 py-4">
        <div className="min-w-0">
          <h1 className="text-[15px] font-semibold tracking-tight">Threads{workspace ? ` · ${workspace}` : ""}</h1>
          <p className="mt-0.5 text-xs text-fg-subtle">Lines of work toward a goal — each task is a stop on the line.</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-line/10 bg-surface-2 p-0.5">
            {FILTERS.map((f) => (
              <button
                key={f.label}
                type="button"
                onClick={() => setFilter(f.status)}
                className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                  filter === f.status ? "bg-surface-3 text-fg shadow-card" : "text-fg-subtle hover:text-fg-muted"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
            <Icon name="plus" size={14} />
            New thread
          </button>
        </div>
      </header>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-3xl">
          {items === null ? (
            <div className="flex flex-col gap-3">
              <div className="skeleton h-28" />
              <div className="skeleton h-28" />
            </div>
          ) : items.length === 0 ? (
            <div className="mx-auto mt-16 max-w-sm text-center text-sm text-fg-subtle">
              <Icon name="thread" size={20} className="mx-auto mb-2 text-fg-faint" />
              No threads here. A thread groups the tasks of one line of work — open one, turn a brainstorm into one, or
              ask an agent to.
            </div>
          ) : (
            <ol className="flex flex-col gap-3">
              {items.map((t) => {
                const counts = lineCounts(t.stops);
                return (
                  <li key={t.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => onOpen(t.id)}
                      onKeyDown={(e) => e.key === "Enter" && onOpen(t.id)}
                      className={`cursor-pointer rounded-xl border border-line/[0.07] bg-surface/60 p-4 transition-colors hover:border-line/[0.14] hover:bg-surface-2 ${
                        t.status === "dropped" ? "opacity-60" : ""
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <Icon name="thread" size={15} className="mt-0.5 shrink-0 text-accent-fg" />
                        <h3 className="min-w-0 flex-1 text-sm font-medium">{t.title}</h3>
                        <span className={`rounded-full px-2 py-px text-2xs font-medium ${THREAD_STATUS_TONE[t.status]}`}>
                          {THREAD_STATUS_LABEL[t.status]}
                        </span>
                        {(t.status === "active" || t.status === "paused") && (
                          <button
                            type="button"
                            className="btn-icon -my-1 h-6 w-6"
                            title="Mark the thread done"
                            aria-label="Mark the thread done"
                            onClick={(e) => {
                              e.stopPropagation();
                              close(t);
                            }}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            <Icon name="check" size={13} />
                          </button>
                        )}
                        <span className="shrink-0 text-2xs text-fg-faint">{timeAgo(t.updatedAt, now)}</span>
                      </div>
                      {t.goal && <p className="mt-1 line-clamp-1 pl-[23px] text-xs text-fg-subtle">{t.goal}</p>}
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 pl-[23px]">
                        <MiniLine stops={t.stops} />
                        <span className="text-2xs tabular-nums text-fg-subtle">
                          {counts.done} done · {counts.now} now · {counts.planned} next
                        </span>
                        <TokenChip tokens={t.tokens} compact extra={["Total of the thread's tasks"]} />
                      </div>
                      {(t.brainstorms > 0 || t.openQuestions > 0) && (
                        <p className="mt-2 flex items-center gap-3 pl-[23px] text-2xs text-fg-subtle">
                          {t.brainstorms > 0 && (
                            <span className="inline-flex items-center gap-1">
                              <Icon name="brain" size={11} /> {t.brainstorms} brainstorm{t.brainstorms === 1 ? "" : "s"}
                            </span>
                          )}
                          {t.openQuestions > 0 && (
                            <span className="inline-flex items-center gap-1 text-st-hold">
                              <Icon name="flag" size={11} /> {t.openQuestions} open question{t.openQuestions === 1 ? "" : "s"}
                            </span>
                          )}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="New thread"
        description="A line of work toward a goal. Add its tasks from the thread page, or let agents put theirs on it."
      >
        <NewThreadForm
          onCreate={async (title, goal) => {
            try {
              const thread = await createThread({ title, goal: goal || undefined, workspace });
              setCreating(false);
              onOpen(thread.id);
            } catch (err) {
              toast(err instanceof Error ? err.message : "API error", "error");
            }
          }}
        />
      </Modal>
    </div>
  );
};

const NewThreadForm = ({ onCreate }: { onCreate: (title: string, goal: string) => void }) => {
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) onCreate(title.trim(), goal.trim());
      }}
    >
      <label className="flex flex-col gap-1 text-xs text-fg-muted">
        Title
        <input autoFocus className="field" placeholder="Lineo as a memory" value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-fg-muted">
        Goal — what does “finished” mean?
        <textarea
          className="field min-h-[72px]"
          placeholder="A new agent finds the why behind any past work"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
      </label>
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={!title.trim()}>
          Create thread
        </button>
      </div>
    </form>
  );
};

