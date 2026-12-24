import { useEffect, useState } from "react";

import { fetchBrainstorms } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import type { Brainstorm } from "../../lib/types";
import { Icon } from "../ui/Icon";
import { TaskStatusIcon } from "../ui/StatusIcon";
import { useToast } from "../ui/Toast";
import { NOTE_STYLE, brainstormTitle } from "./notes";

interface BrainstormListProps {
  workspace?: string;
  now: number;
  onOpen: (id: number) => void;
  onOpenTask: (id: number) => void;
}

const REFRESH_MS = 15000;

/** Research, ideas and discussions outside tasks, with what came out of them. */
export const BrainstormList = ({ workspace, now, onOpen, onOpenTask }: BrainstormListProps) => {
  const toast = useToast();
  const [items, setItems] = useState<Brainstorm[] | null>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [untitled, setUntitled] = useState(false);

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
  }, [workspace, search, untitled, toast]);

  useEffect(() => {
    document.title = "Brainstorms · Lineo";
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line/[0.06] px-6 py-4">
        <div className="min-w-0">
          <h1 className="text-[15px] font-semibold tracking-tight">Brainstorms{workspace ? ` · ${workspace}` : ""}</h1>
          <p className="mt-0.5 text-xs text-fg-subtle">
            Research, ideas and discussions outside tasks — filed automatically, with what came out of them.
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <label className="relative">
            <Icon name="search" size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input
              className="field h-8 w-56 py-1 pl-8"
              placeholder="Find a discussion…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button
            type="button"
            className={`btn-secondary ${untitled ? "border-accent/40 text-accent-fg" : ""}`}
            onClick={() => setUntitled((v) => !v)}
            title="Untitled discussions without notes are provisional: hidden by default"
          >
            {untitled ? "Hide untitled" : "Show untitled"}
          </button>
        </div>
      </header>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-3xl">
          {items === null ? (
            <div className="flex flex-col gap-3">
              <div className="skeleton h-24" />
              <div className="skeleton h-24" />
            </div>
          ) : items.length === 0 ? (
            <div className="mx-auto mt-16 max-w-sm text-center text-sm text-fg-subtle">
              <Icon name="brain" size={20} className="mx-auto mb-2 text-fg-faint" />
              {search ? (
                "No discussion matches."
              ) : (
                <>
                  No brainstorms yet. Ask an agent something that isn't work — research, an idea, “where are we?” — and
                  the discussion shows up here with the ideas that came out of it.
                </>
              )}
            </div>
          ) : (
            <ol className="flex flex-col gap-3">
              {items.map((b) => (
                <li key={b.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpen(b.id)}
                    onKeyDown={(e) => e.key === "Enter" && onOpen(b.id)}
                    className={`cursor-pointer rounded-xl border border-line/[0.07] bg-surface/60 p-4 transition-colors hover:border-line/[0.14] hover:bg-surface-2 ${
                      b.status === "archived" ? "opacity-60" : ""
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <Icon name="brain" size={15} className="mt-0.5 shrink-0 text-accent-fg" />
                      <h3 className={`min-w-0 flex-1 text-sm font-medium ${b.title ? "" : "italic text-fg-muted"}`}>
                        {brainstormTitle(b.title)}
                      </h3>
                      {b.status === "archived" && (
                        <span className="rounded-md border border-line/10 px-1.5 py-px text-2xs text-fg-subtle">archived</span>
                      )}
                      <span className="shrink-0 text-2xs text-fg-faint">{timeAgo(b.updatedAt, now)}</span>
                    </div>
                    <p className="mt-1 pl-[23px] text-2xs text-fg-subtle">
                      {[
                        b.workspace,
                        `${b.messages} message${b.messages === 1 ? "" : "s"}`,
                        `${b.notes.length} note${b.notes.length === 1 ? "" : "s"}`,
                        b.tasks.length ? `${b.tasks.length} task${b.tasks.length === 1 ? "" : "s"}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {b.summary && <p className="mt-2 line-clamp-2 pl-[23px] text-xs text-fg-muted">{b.summary}</p>}
                    {b.notes.length > 0 && (
                      <ul className="mt-3 flex flex-col gap-1 pl-[23px]">
                        {b.notes.filter((n) => !n.resolved && !n.superseded).slice(0, 3).map((n) => (
                          <li key={n.id} className="flex items-start gap-2 text-xs text-fg-muted">
                            <Icon name={NOTE_STYLE[n.kind].icon} size={12} className={`mt-0.5 shrink-0 ${NOTE_STYLE[n.kind].tone}`} />
                            <span className="line-clamp-1">{n.text}</span>
                          </li>
                        ))}
                        {b.notes.length > 3 && <li className="text-2xs text-fg-faint">+ {b.notes.length - 3} more</li>}
                      </ul>
                    )}
                    {b.tasks.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5 pl-[23px]">
                        {b.tasks.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenTask(t.id);
                            }}
                            className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-line/10 bg-surface-2 px-2 py-0.5 text-2xs text-fg-muted transition-colors hover:border-line/20 hover:text-fg"
                          >
                            <TaskStatusIcon status={t.status} size={11} />
                            <span className="truncate">{t.title}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
};
