import { useCallback, useEffect, useState } from "react";

import { deletePage, fetchPage, pageMarkdownUrl } from "../../lib/api";
import { isTyping, timeAgo } from "../../lib/format";
import type { Agent, PageDetail, PageItem, PageItemKind } from "../../lib/types";
import { Icon, type IconName } from "../ui/Icon";
import { Menu, MenuItem } from "../ui/Menu";
import { TaskStatusIcon } from "../ui/StatusIcon";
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

const SECTIONS: { kind: PageItemKind; label: string; icon: IconName; tone: string }[] = [
  { kind: "decision", label: "Decisions", icon: "check", tone: "text-st-done" },
  { kind: "pitfall", label: "Pitfalls", icon: "alert", tone: "text-st-hold" },
  { kind: "code", label: "Where it lives in the code", icon: "terminal", tone: "text-st-progress" },
  { kind: "question", label: "Open questions", icon: "flag", tone: "text-accent-fg" },
];

/** A knowledge page, as the agents keep it. Read-only for the human (export or delete). */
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
      <div className="flex flex-col gap-3 p-6">
        <div className="skeleton h-4 w-40" />
        <div className="skeleton h-7 w-80" />
        <div className="skeleton h-40 w-full max-w-3xl" />
      </div>
    );
  }
  const agentName = (id?: number) => (id != null ? agents.find((a) => a.id === id)?.name ?? "an agent" : "an agent");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-b border-line/[0.06] px-6 pb-4 pt-4">
        <div className="flex items-center gap-3">
          <nav className="flex min-w-0 items-center gap-2 text-sm">
            <button type="button" onClick={onBack} className="text-fg-subtle transition-colors hover:text-fg">
              Knowledge
            </button>
            {page.workspace && (
              <>
                <Icon name="chevronRight" size={13} className="text-fg-faint" />
                <span className="text-fg-subtle">{page.workspace}</span>
              </>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              className="btn-secondary"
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
              title={`Download ${slug(page.title)}.md`}
              onClick={() => saveMarkdown(pageMarkdownUrl(page.id), `${slug(page.title)}.md`).catch(onError)}
            >
              <Icon name="download" size={15} />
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
              )}
            </Menu>
          </div>
        </div>
        <h1 className="mt-2 flex items-center gap-2 text-xl font-semibold tracking-tight">
          <Icon name="book" size={18} className="text-accent-fg" />
          {page.title}
        </h1>
        <p className="mt-1 text-2xs text-fg-faint">
          updated by {agentName(page.updatedByAgentId)} {timeAgo(page.updatedAt, now)}
          {page.updatedByTaskId != null && (
            <>
              {" "}
              ·{" "}
              <button type="button" className="hover:text-fg-muted hover:underline" onClick={() => onOpenTask(page.updatedByTaskId!)}>
                finishing #{page.updatedByTaskId}
              </button>
            </>
          )}{" "}
          · written by agents — ask one to change it
        </p>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <article className="scroll-thin min-h-0 overflow-y-auto border-line/[0.06] px-6 py-5 lg:border-r">
          <div className="max-w-2xl">
            {page.what && <p className="mb-5 text-[15px] leading-relaxed text-fg">{page.what}</p>}
            {page.how && (
              <section className="mb-6">
                <h2 className="panel-title mb-2">How it works</h2>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg-muted">{page.how}</p>
              </section>
            )}
            {SECTIONS.map((section) => {
              const items = page.itemList.filter((i) => i.kind === section.kind);
              if (!items.length) return null;
              return (
                <section key={section.kind} className="mb-6">
                  <h2 className={`mb-2 flex items-center gap-1.5 text-xs font-semibold ${section.tone}`}>
                    <Icon name={section.icon} size={13} />
                    {section.label}
                  </h2>
                  <ul className="flex flex-col gap-1.5">
                    {items
                      .sort((a, b) => Number(a.resolved) - Number(b.resolved))
                      .map((item) => (
                        <Item key={item.id} item={item} code={section.kind === "code"} onOpenTask={onOpenTask} onOpenBrainstorm={onOpenBrainstorm} />
                      ))}
                  </ul>
                </section>
              );
            })}
            {!page.what && !page.how && page.itemList.length === 0 && <p className="text-sm text-fg-subtle">This page is empty.</p>}
          </div>
        </article>

        <aside className="scroll-thin min-h-0 overflow-y-auto px-6 py-5">
          <h2 className="panel-title mb-3">Shaped by</h2>
          {page.taskList.length === 0 ? (
            <p className="text-sm text-fg-subtle">No task yet.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {page.taskList.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onOpenTask(t.id)}
                    className="flex w-full items-center gap-2 rounded-lg border border-line/[0.07] bg-surface/60 px-3 py-2 text-left text-sm transition-colors hover:border-line/[0.14] hover:bg-surface-2"
                  >
                    <TaskStatusIcon status={t.status} size={13} />
                    <span className="min-w-0 flex-1 truncate">{t.title}</span>
                    <span className="text-2xs text-fg-faint">#{t.id}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <h2 className="panel-title mb-3 mt-7">History</h2>
          <ol className="flex flex-col gap-2">
            {page.revisions.map((r) => (
              <li key={r.id} className="text-xs text-fg-subtle">
                <span className="text-fg-muted">{r.change}</span>
                <span className="block text-2xs text-fg-faint">
                  {agentName(r.agentId)} · {timeAgo(r.createdAt, now)}
                  {r.taskId != null && ` · task #${r.taskId}`}
                </span>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
};

const Item = ({
  item,
  code,
  onOpenTask,
  onOpenBrainstorm,
}: {
  item: PageItem;
  code: boolean;
  onOpenTask: (id: number) => void;
  onOpenBrainstorm: (id: number) => void;
}) => (
  <li
    className={`flex items-start gap-2 rounded-lg border border-line/[0.07] px-3 py-2 text-sm ${
      item.resolved ? "text-fg-faint" : "bg-surface/60 text-fg-muted"
    }`}
  >
    <span className={`min-w-0 flex-1 whitespace-pre-wrap ${code ? "font-mono text-xs" : ""} ${item.resolved ? "line-through" : ""}`}>
      {item.text}
    </span>
    {item.resolved && <span className="shrink-0 text-2xs">closed</span>}
    <span className="flex shrink-0 items-center gap-1 text-2xs text-fg-faint">
      {item.taskId != null && (
        <button type="button" className="hover:text-fg-muted hover:underline" onClick={() => onOpenTask(item.taskId!)}>
          #{item.taskId}
        </button>
      )}
      {item.brainstormId != null && (
        <button type="button" className="inline-flex items-center gap-0.5 hover:text-fg-muted" onClick={() => onOpenBrainstorm(item.brainstormId!)}>
          <Icon name="brain" size={10} />
          {item.brainstormId}
        </button>
      )}
    </span>
  </li>
);
