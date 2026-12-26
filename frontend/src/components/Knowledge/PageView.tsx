import { useCallback, useEffect, useState } from "react";

import { deletePage, fetchPage, pageMarkdownUrl, setPageOutdated } from "../../lib/api";
import { splitDecision } from "../../lib/decisions";
import { isTyping, timeAgo } from "../../lib/format";
import type { Agent, PageDetail, PageItem, PageItemKind } from "../../lib/types";
import { Crumbs } from "../ui/Crumbs";
import { Icon } from "../ui/Icon";
import { InlineCode } from "../ui/InlineCode";
import { Menu, MenuItem } from "../ui/Menu";
import { StateLabel } from "../ui/StateLabel";
import { useToast } from "../ui/Toast";
import { saveMarkdown, slug } from "./download";

interface PageViewProps {
  pageId: number;
  agents: Agent[];
  now: number;
  onBack: () => void;
  onOpenTask: (id: number) => void;
  onOpenBrainstorm: (id: number) => void;
}

const SECTIONS: { kind: PageItemKind; label: string }[] = [
  { kind: "decision", label: "Decided" },
  { kind: "pitfall", label: "Watch out" },
  { kind: "question", label: "Still open" },
  { kind: "code", label: "In the code" },
];

/** A knowledge page, as the agents keep it. The human can export it, set it aside or delete it. */
export const PageView = ({ pageId, agents, now, onBack, onOpenTask, onOpenBrainstorm }: PageViewProps) => {
  const toast = useToast();
  const [page, setPage] = useState<PageDetail | null>(null);
  const onError = useCallback((err: unknown) => toast(err instanceof Error ? err.message : "API error", "error"), [toast]);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchPage(pageId)
        .then((p) => !cancelled && setPage(p))
        .catch((err) => !cancelled && onError(err));
    load();
    const id = window.setInterval(load, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [pageId, onError]);

  useEffect(() => {
    if (page) document.title = `${page.title} · Lineo`;
  }, [page]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => !isTyping(e) && e.key === "Escape" && onBack();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  if (!page) {
    return (
      <div className="page page-wide flex flex-col gap-3">
        <div className="skeleton h-4 w-40" />
        <div className="skeleton h-7 w-80" />
        <div className="skeleton h-40 w-full max-w-3xl" />
      </div>
    );
  }
  const agentName = (id?: number) => (id != null ? (agents.find((a) => a.id === id)?.name ?? "an agent") : "an agent");

  return (
    <div className="page page-wide">
      <Crumbs path={[{ label: "Memory", onOpen: onBack }, ...(page.workspace ? [{ label: page.workspace }] : [])]}>
        <button
          type="button"
          className="btn-ghost"
          onClick={() =>
            saveMarkdown(pageMarkdownUrl(page.id), "", "copy")
              .then(() => toast("Copied as Markdown", "success"))
              .catch(onError)
          }
        >
          <Icon name="copy" size={13} /> Copy Markdown
        </button>
        <button
          type="button"
          className="btn-icon"
          aria-label="Download as Markdown"
          title={`Download ${slug(page.title)}.md`}
          onClick={() => saveMarkdown(pageMarkdownUrl(page.id), `${slug(page.title)}.md`).catch(onError)}
        >
          <Icon name="download" size={15} />
        </button>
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
                onSelect={async () => {
                  close();
                  try {
                    const { outdated } = await setPageOutdated(page.id, !page.outdated);
                    setPage({ ...page, outdated });
                    toast(outdated ? "Set aside: agents no longer get it" : "Current again", "success");
                  } catch (err) {
                    onError(err);
                  }
                }}
              >
                <Icon name={page.outdated ? "check" : "clock"} size={14} /> {page.outdated ? "Mark as current" : "Mark as outdated"}
              </MenuItem>
              <MenuItem
                onSelect={async () => {
                  close();
                  if (!confirm(`Delete the page “${page.title}”? Agents may start it again.`)) return;
                  try {
                    await deletePage(page.id);
                    toast("Page deleted", "success");
                    onBack();
                  } catch (err) {
                    onError(err);
                  }
                }}
              >
                <span className="flex items-center gap-2 text-st-danger">
                  <Icon name="trash" size={14} /> Delete page
                </span>
              </MenuItem>
            </>
          )}
        </Menu>
      </Crumbs>
      {page.outdated && <StateLabel tone="text-st-hold">Outdated: kept as history, agents don't get it</StateLabel>}
      <h1 className="page-title mt-1">{page.title}</h1>
      {page.what && (
        <p className="lead mt-3">
          <InlineCode text={page.what} />
        </p>
      )}

      <div className="mt-10 grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_288px]">
        <article className="min-w-0">
          {page.how && (
            <section className="mb-11 max-w-[68ch]">
              <h2 className="mb-2 font-semibold">How it works</h2>
              <div className="whitespace-pre-wrap break-words text-fg-muted">
                <InlineCode text={page.how} />
              </div>
            </section>
          )}
          {SECTIONS.map((section) => {
            const items = page.itemList.filter((i) => i.kind === section.kind);
            if (!items.length) return null;
            return (
              <section key={section.kind} className="mb-11">
                <h2 className="mb-1 font-semibold">{section.label}</h2>
                <ul>
                  {items
                    .sort((a, b) => Number(a.resolved) - Number(b.resolved))
                    .map((item) => (
                      <Item key={item.id} item={item} onOpenTask={onOpenTask} onOpenBrainstorm={onOpenBrainstorm} />
                    ))}
                </ul>
              </section>
            );
          })}
          {!page.what && !page.how && page.itemList.length === 0 && <p className="text-fg-muted">This page is empty.</p>}
        </article>

        <aside className="flex min-w-0 flex-col gap-9">
          <section>
            <h2 className="panel-title mb-1.5">Where it comes from</h2>
            {page.taskList.length === 0 && <p className="text-sm text-fg-subtle">No task yet.</p>}
            {page.taskList.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onOpenTask(t.id)}
                className="block w-full py-1 text-left text-sm text-fg-muted transition-colors hover:text-fg"
              >
                {t.title}
              </button>
            ))}
          </section>
          <details>
            <summary className="cursor-pointer text-sm font-medium text-fg-subtle transition-colors hover:text-fg">
              History, updated {timeAgo(page.updatedAt, now)}
            </summary>
            <ol className="mt-3 flex flex-col gap-3">
              {page.revisions.map((r) => (
                <li key={r.id} className="text-sm text-fg-muted">
                  {r.change}
                  <span className="block text-xs text-fg-subtle">
                    {r.agentId != null ? agentName(r.agentId) : "you"}, {timeAgo(r.createdAt, now)}
                    {r.taskId != null && `, task #${r.taskId}`}
                  </span>
                </li>
              ))}
            </ol>
          </details>
        </aside>
      </div>
    </div>
  );
};

/** A choice reads as a title with its why under it; the rest as one text. */
const Item = ({
  item,
  onOpenTask,
  onOpenBrainstorm,
}: {
  item: PageItem;
  onOpenTask: (id: number) => void;
  onOpenBrainstorm: (id: number) => void;
}) => {
  const { choice, why } = item.kind === "decision" ? splitDecision(item.text) : { choice: item.text, why: undefined };
  return (
    <li
      className={`grid gap-x-6 gap-y-0.5 border-b border-line/[0.08] py-3.5 md:grid-cols-[minmax(0,1fr)_auto] ${item.resolved ? "text-fg-subtle" : ""}`}
    >
      <span
        className={`max-w-[70ch] whitespace-pre-wrap break-words ${item.kind === "code" ? "font-mono text-xs leading-6 text-fg-muted" : item.kind === "decision" && !item.resolved ? "font-medium" : ""}`}
      >
        <InlineCode text={choice} />
        {item.resolved && " (closed)"}
      </span>
      <span className="flex items-start gap-3 text-xs text-fg-subtle md:pt-0.5">
        {item.taskId != null && (
          <button type="button" className="hover:text-fg hover:underline" onClick={() => onOpenTask(item.taskId!)}>
            from #{item.taskId}
          </button>
        )}
        {item.brainstormId != null && (
          <button type="button" className="hover:text-fg hover:underline" onClick={() => onOpenBrainstorm(item.brainstormId!)}>
            from a discussion
          </button>
        )}
      </span>
      {why && (
        <span className="max-w-[68ch] whitespace-pre-wrap break-words text-fg-muted md:col-start-1">
          <InlineCode text={why} />
        </span>
      )}
    </li>
  );
};
