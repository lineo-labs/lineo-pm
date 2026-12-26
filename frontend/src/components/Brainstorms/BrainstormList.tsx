import { useEffect, useState } from "react";

import { cleanupBrainstorms, deleteBrainstorm, fetchBrainstorms } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import type { Brainstorm } from "../../lib/types";
import { MemoryHeader, type MemorySection } from "../Memory/MemoryHeader";
import { Icon } from "../ui/Icon";
import { TaskStatusIcon } from "../ui/StatusIcon";
import { useToast } from "../ui/Toast";
import { brainstormTitle } from "./notes";

interface BrainstormListProps {
  workspace?: string;
  now: number;
  onOpen: (id: number) => void;
  onOpenTask: (id: number) => void;
  onSection: (section: MemorySection) => void;
}

const REFRESH_MS = 15000;

/** Research, ideas and discussions outside tasks, with what came out of them. */
export const BrainstormList = ({ workspace, now, onOpen, onOpenTask, onSection }: BrainstormListProps) => {
  const toast = useToast();
  const [items, setItems] = useState<Brainstorm[] | null>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [untitled, setUntitled] = useState(false);
  const [reload, setReload] = useState(0);

  const remove = async (b: Brainstorm) => {
    if (!confirm(`Delete “${brainstormTitle(b.title)}” with its notes and conversation? Its tasks stay.`)) return;
    try {
      await deleteBrainstorm(b.id);
      setItems((current) => current?.filter((x) => x.id !== b.id) ?? null);
      toast("Discussion deleted", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "API error", "error");
    }
  };
  const cleanUp = async () => {
    if (!confirm("Delete the discussions nothing came out of — untitled, without notes, tasks or threads, idle for 10 minutes?")) return;
    try {
      const deleted = await cleanupBrainstorms(workspace);
      toast(deleted.length ? `${deleted.length} empty discussion${deleted.length === 1 ? "" : "s"} deleted` : "Nothing to clean up", "success");
      setReload((v) => v + 1);
    } catch (err) {
      toast(err instanceof Error ? err.message : "API error", "error");
    }
  };

  useEffect(() => {
    const id = window.setTimeout(() => setSearch(query.trim()), 250);
    return () => window.clearTimeout(id);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchBrainstorms({ workspace, q: search || undefined, includeUntitled: untitled })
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
  }, [workspace, search, untitled, toast, reload]);

  useEffect(() => {
    document.title = "Discussions · Lineo";
  }, []);

  return (
    <div className="page">
      <MemoryHeader
        section="brainstorms"
        onSection={onSection}
        actions={
          <>
            <input
              className="field max-w-xs"
              aria-label="Find a discussion"
              placeholder="Find a discussion"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                className="btn-ghost"
                aria-pressed={untitled}
                onClick={() => setUntitled((v) => !v)}
                title="Untitled discussions without notes are provisional: hidden by default"
              >
                {untitled ? "Hide untitled" : "Show untitled"}
              </button>
              <button type="button" className="btn-ghost" onClick={cleanUp} title="Delete the discussions nothing came out of">
                Clean up empty
              </button>
            </div>
          </>
        }
      />
      <div className="mt-3">
        {items === null ? (
          <div className="skeleton mt-4 h-40" />
        ) : items.length === 0 ? (
          <p className="mt-6 max-w-[64ch] text-fg-muted">
            {search
              ? "No discussion matches."
              : "No discussions kept yet. In a chat with an agent, write /brainstorm to keep the conversation and what comes out of it."}
          </p>
        ) : (
          <ol>
            {items.map((b) => {
              const live = b.notes.filter((n) => !n.resolved && !n.superseded);
              const count = (kind: string, word: string) => {
                const n = live.filter((x) => x.kind === kind).length;
                return n ? `${n} ${word}${n === 1 ? "" : "s"}` : null;
              };
              return (
                <li key={b.id} className={`group relative border-b border-line/[0.08] py-4 ${b.status === "archived" ? "opacity-70" : ""}`}>
                  <button type="button" onClick={() => onOpen(b.id)} className="block w-full pr-10 text-left">
                    <span className={`row-link font-medium ${b.title ? "" : "text-fg-muted"}`}>{brainstormTitle(b.title)}</span>
                    {b.summary && <span className="mt-0.5 line-clamp-2 max-w-[70ch] text-fg-muted">{b.summary}</span>}
                    <span className="mt-1 block text-xs text-fg-subtle">
                      {[
                        b.status === "archived" ? "archived" : null,
                        count("decision", "decision"),
                        count("idea", "idea"),
                        count("question", "open question"),
                        timeAgo(b.updatedAt, now),
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn-icon on-hover absolute right-0 top-4 hover:text-st-danger"
                    title="Delete this discussion"
                    aria-label={`Delete ${brainstormTitle(b.title)}`}
                    onClick={() => remove(b)}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                  {b.tasks.length > 0 && (
                    <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      {b.tasks.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onOpenTask(t.id)}
                          className="inline-flex max-w-full items-center gap-1.5 text-fg-muted transition-colors hover:text-fg"
                        >
                          <TaskStatusIcon status={t.status} size={12} />
                          <span className="truncate">{t.title}</span>
                        </button>
                      ))}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
};
