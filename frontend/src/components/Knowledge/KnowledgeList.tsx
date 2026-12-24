import { useEffect, useState } from "react";

import { exportPagesUrl, fetchPages } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import type { KnowledgePage } from "../../lib/types";
import { Icon } from "../ui/Icon";
import { useToast } from "../ui/Toast";
import { saveMarkdown } from "./download";

interface KnowledgeListProps {
  workspace?: string;
  now: number;
  onOpen: (id: number) => void;
}

const REFRESH_MS = 20000;

/** What the project knows, by topic — written by the agents as they finish tasks. */
export const KnowledgeList = ({ workspace, now, onOpen }: KnowledgeListProps) => {
  const toast = useToast();
  const [pages, setPages] = useState<KnowledgePage[] | null>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const id = window.setTimeout(() => setSearch(query.trim()), 250);
    return () => window.clearTimeout(id);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchPages({ workspace, q: search || undefined })
        .then((data) => !cancelled && setPages(data))
        .catch((err) => {
          if (cancelled) return;
          toast(err instanceof Error ? err.message : "API error", "error");
          setPages((prev) => prev ?? []);
        });
    load();
    const id = window.setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [workspace, search, toast]);

  useEffect(() => {
    document.title = "Knowledge · Lineo";
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line/[0.06] px-6 py-4">
        <div className="min-w-0">
          <h1 className="text-[15px] font-semibold tracking-tight">Knowledge{workspace ? ` · ${workspace}` : ""}</h1>
          <p className="mt-0.5 text-xs text-fg-subtle">
            What the project knows, by topic — written by the agents as they finish tasks.
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <label className="relative">
            <Icon name="search" size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input className="field h-8 w-56 py-1 pl-8" placeholder="Find a topic…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <button
            type="button"
            className="btn-secondary"
            disabled={!pages?.length}
            title="All pages in one Markdown file"
            onClick={() =>
              saveMarkdown(exportPagesUrl(workspace), `lineo-knowledge${workspace ? `-${workspace}` : ""}.md`).catch((err) =>
                toast(err instanceof Error ? err.message : "Export failed", "error"),
              )
            }
          >
            <Icon name="download" size={13} /> Export Markdown
          </button>
        </div>
      </header>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-3xl">
          {pages === null ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="skeleton h-24" />
              <div className="skeleton h-24" />
            </div>
          ) : pages.length === 0 ? (
            <div className="mx-auto mt-16 max-w-sm text-center text-sm text-fg-subtle">
              <Icon name="book" size={20} className="mx-auto mb-2 text-fg-faint" />
              {search
                ? "No page about that."
                : "No pages yet. When an agent finishes a task, Lineo asks it to write down what the project now knows: one page per topic."}
            </div>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {pages.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(p.id)}
                    className="flex h-full w-full flex-col rounded-xl border border-line/[0.07] bg-surface/60 p-4 text-left transition-colors hover:border-line/[0.14] hover:bg-surface-2"
                  >
                    <span className="flex items-start gap-2">
                      <Icon name="book" size={15} className="mt-0.5 shrink-0 text-accent-fg" />
                      <span className="min-w-0 flex-1 text-sm font-medium">{p.title}</span>
                    </span>
                    {p.what && <span className="mt-1.5 line-clamp-3 pl-[23px] text-xs text-fg-muted">{p.what}</span>}
                    <span className="mt-auto pl-[23px] pt-3 text-2xs text-fg-faint">
                      {p.items} items · {p.tasks} task{p.tasks === 1 ? "" : "s"} · updated {timeAgo(p.updatedAt, now)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
