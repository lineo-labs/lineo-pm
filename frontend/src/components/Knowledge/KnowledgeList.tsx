import { useEffect, useState } from "react";

import { exportPagesUrl, fetchPages } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import type { KnowledgePage } from "../../lib/types";
import { MemoryHeader, type MemorySection } from "../Memory/MemoryHeader";
import { Icon } from "../ui/Icon";
import { InlineCode } from "../ui/InlineCode";
import { useToast } from "../ui/Toast";
import { saveMarkdown } from "./download";

interface KnowledgeListProps {
  workspace?: string;
  now: number;
  onOpen: (id: number) => void;
  onSection: (section: MemorySection) => void;
}

const REFRESH_MS = 20000;

/** What the project knows, by topic — written by the agents as they finish tasks. */
export const KnowledgeList = ({ workspace, now, onOpen, onSection }: KnowledgeListProps) => {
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
    document.title = "Memory · Lineo";
  }, []);

  const current = (pages ?? []).filter((p) => !p.outdated);
  const outdated = (pages ?? []).filter((p) => p.outdated);
  const row = (p: KnowledgePage) => (
    <li key={p.id}>
      <button type="button" onClick={() => onOpen(p.id)} className="group block w-full border-b border-line/[0.08] py-4 text-left">
        <span className="flex items-baseline gap-4">
          <span className="row-link min-w-0 flex-1 font-medium">{p.title}</span>
          <span className="shrink-0 text-xs text-fg-subtle">{timeAgo(p.updatedAt, now)}</span>
        </span>
        {p.what && (
          <span className="mt-0.5 line-clamp-2 max-w-[70ch] text-fg-muted">
            <InlineCode text={p.what} />
          </span>
        )}
      </button>
    </li>
  );

  return (
    <div className="page">
      <MemoryHeader
        section="knowledge"
        onSection={onSection}
        actions={
          <>
            <input
              className="field max-w-xs"
              aria-label="Find a page"
              placeholder="Find a page"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="button"
              className="btn-ghost ml-auto"
              disabled={!pages?.length}
              title="All pages in one Markdown file"
              onClick={() =>
                saveMarkdown(exportPagesUrl(workspace), `lineo-knowledge${workspace ? `-${workspace}` : ""}.md`).catch((err) =>
                  toast(err instanceof Error ? err.message : "Export failed", "error"),
                )
              }
            >
              <Icon name="download" size={14} /> Export Markdown
            </button>
          </>
        }
      />
      <div className="mt-3">
        {pages === null ? (
          <div className="skeleton mt-4 h-40" />
        ) : pages.length === 0 ? (
          <p className="mt-6 max-w-[64ch] text-fg-muted">
            {search
              ? "No page about that."
              : "No pages yet. When an agent finishes a task it writes down what the project now knows, one page per topic."}
          </p>
        ) : (
          <>
            <ul>{current.map(row)}</ul>
            {outdated.length > 0 && (
              <details className="mt-8" open={!current.length || undefined}>
                <summary className="cursor-pointer text-sm text-fg-subtle hover:text-fg">
                  {outdated.length} outdated page{outdated.length === 1 ? "" : "s"}
                </summary>
                <ul>{outdated.map(row)}</ul>
              </details>
            )}
          </>
        )}
      </div>
    </div>
  );
};
