import { useEffect, useState, type ReactNode } from "react";

import { fetchDigest, fetchDigestMarkdown, type Digest as DigestData, type DigestNote, type DigestTask } from "../../lib/api";
import { formatSeconds, formatTokens, timeAgo } from "../../lib/format";
import { Icon, type IconName } from "../ui/Icon";
import { TaskStatusIcon } from "../ui/StatusIcon";
import { useToast } from "../ui/Toast";
import { MiniLine, THREAD_STATUS_LABEL, THREAD_STATUS_TONE } from "../Threads/line";

interface DigestProps {
  workspace?: string;
  now: number;
  onOpenTask: (id: number) => void;
  onOpenThread: (id: number) => void;
  onOpenPage: (id: number) => void;
  onOpenBrainstorm: (id: number) => void;
}

const PERIODS = [
  { days: 1, label: "Today" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
];

/** What changed in a period, across everything: threads that moved, decisions, knowledge, discussions. */
export const Digest = ({ workspace, now, onOpenTask, onOpenThread, onOpenPage, onOpenBrainstorm }: DigestProps) => {
  const toast = useToast();
  const [days, setDays] = useState(1);
  const [data, setData] = useState<DigestData | null>(null);

  useEffect(() => {
    setData(null);
    fetchDigest(days, workspace)
      .then(setData)
      .catch((err) => toast(err instanceof Error ? err.message : "API error", "error"));
  }, [days, workspace, toast]);

  useEffect(() => {
    document.title = "Digest · Lineo";
  }, []);

  const exportMarkdown = async (mode: "copy" | "download") => {
    try {
      const md = await fetchDigestMarkdown(days, workspace);
      if (mode === "copy") {
        await navigator.clipboard.writeText(md);
        toast("Digest copied as Markdown", "success");
      } else {
        const url = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = `lineo-digest-${new Date().toISOString().slice(0, 10)}.md`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Export failed", "error");
    }
  };

  const empty =
    data && !data.threads.length && !data.otherTasks.length && !data.pages.length && !data.discussions.length && !data.decisions.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line/[0.06] px-6 py-4">
        <div className="min-w-0">
          <h1 className="text-[15px] font-semibold tracking-tight">Digest{workspace ? ` · ${workspace}` : ""}</h1>
          <p className="mt-0.5 text-xs text-fg-subtle">What changed — by line of work, with the decisions, knowledge and discussions.</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-line/10 bg-surface-2 p-0.5">
            {PERIODS.map((p) => (
              <button
                key={p.days}
                type="button"
                onClick={() => setDays(p.days)}
                className={`rounded-md px-2.5 py-1 text-xs transition-colors ${days === p.days ? "bg-surface-3 text-fg shadow-card" : "text-fg-subtle hover:text-fg-muted"}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn-secondary" onClick={() => exportMarkdown("copy")}>
            <Icon name="copy" size={13} />
            Copy Markdown
          </button>
          <button type="button" className="btn-icon" title="Download Markdown" onClick={() => exportMarkdown("download")}>
            <Icon name="download" size={15} />
          </button>
        </div>
      </header>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-3xl">
          {data === null ? (
            <div className="flex flex-col gap-3">
              <div className="skeleton h-16" />
              <div className="skeleton h-40" />
              <div className="skeleton h-28" />
            </div>
          ) : empty ? (
            <div className="mt-16 text-center text-sm text-fg-subtle">
              <Icon name="list" size={18} className="mx-auto mb-2 text-fg-faint" />
              Nothing happened in this period.
            </div>
          ) : (
            <>
              <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {(
                  [
                    [data.totals.tasksFinished, "tasks finished"],
                    [data.totals.tasksMoving, "in progress"],
                    [data.totals.decisions, "decisions"],
                    [data.totals.pages, "pages updated"],
                    [data.totals.openQuestions, "open questions"],
                    [
                      data.totals.tokens ? formatTokens(data.totals.tokens) : formatSeconds(data.totals.workSeconds),
                      data.totals.tokens ? `tokens · Lineo ${data.totals.lineoShare}%` : "working time",
                    ],
                  ] as [ReactNode, string][]
                ).map(([value, label]) => (
                  <div key={label} className="rounded-xl border border-line/[0.07] bg-surface/60 px-4 py-3">
                    <div className="text-xl font-semibold tabular-nums">{value}</div>
                    <div className="text-xs text-fg-subtle">{label}</div>
                  </div>
                ))}
              </div>

              {data.threads.map((thread) => (
                <section key={thread.id} className="mb-8 rounded-xl border border-line/[0.07] bg-surface/40 p-4">
                  <button type="button" onClick={() => onOpenThread(thread.id)} className="flex w-full items-start gap-2 text-left">
                    <Icon name="thread" size={15} className="mt-0.5 shrink-0 text-accent-fg" />
                    <h2 className="min-w-0 flex-1 text-sm font-semibold hover:underline">{thread.title}</h2>
                    <span className={`rounded-full px-2 py-px text-2xs font-medium ${THREAD_STATUS_TONE[thread.status]}`}>
                      {THREAD_STATUS_LABEL[thread.status]}
                    </span>
                  </button>
                  {thread.goal && <p className="mt-1 pl-[23px] text-xs italic text-fg-subtle">{thread.goal}</p>}
                  <div className="mt-2 pl-[23px]">
                    <MiniLine stops={thread.stops} />
                  </div>
                  {thread.summary && <p className="mt-3 pl-[23px] text-sm text-fg-muted">{thread.summary}</p>}
                  <TaskList tasks={thread.tasks} now={now} onOpenTask={onOpenTask} className="mt-3 pl-[23px]" />
                  <NoteList title="Decisions" icon="check" tone="text-st-done" notes={thread.decisions} onOpenBrainstorm={onOpenBrainstorm} />
                  <NoteList title="Open questions" icon="flag" tone="text-st-hold" notes={thread.questions} onOpenBrainstorm={onOpenBrainstorm} />
                </section>
              ))}

              {data.otherTasks.length > 0 && (
                <Section title="Other work" icon="layers">
                  <TaskList tasks={data.otherTasks} now={now} onOpenTask={onOpenTask} />
                </Section>
              )}

              {data.decisions.length > 0 && (
                <Section title="Decisions in discussions" icon="check">
                  <NoteList notes={data.decisions} icon="check" tone="text-st-done" onOpenBrainstorm={onOpenBrainstorm} plain />
                </Section>
              )}

              {data.pages.length > 0 && (
                <Section title="Knowledge" icon="book">
                  <ul className="flex flex-col gap-1.5">
                    {data.pages.map((page) => (
                      <li key={page.id}>
                        <button
                          type="button"
                          onClick={() => onOpenPage(page.id)}
                          className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-line/[0.04]"
                        >
                          <Icon name="book" size={13} className="mt-0.5 shrink-0 text-accent-fg" />
                          <span className="min-w-0 flex-1">
                            <span className="font-medium">{page.title}</span>
                            <span className="ml-2 text-2xs text-fg-faint">{page.created ? "new" : "updated"}</span>
                            {page.what && <span className="block text-xs text-fg-subtle">{page.what}</span>}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}

              {data.discussions.length > 0 && (
                <Section title="Discussions" icon="brain">
                  <ul className="flex flex-col gap-1.5">
                    {data.discussions.map((b) => (
                      <li key={b.id}>
                        <button
                          type="button"
                          onClick={() => onOpenBrainstorm(b.id)}
                          className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-line/[0.04]"
                        >
                          <Icon name="brain" size={13} className="mt-0.5 shrink-0 text-accent-fg" />
                          <span className="min-w-0 flex-1">
                            <span className={`font-medium ${b.title ? "" : "italic text-fg-muted"}`}>{b.title || "Untitled discussion"}</span>
                            {b.newNotes > 0 && <span className="ml-2 text-2xs text-fg-faint">{b.newNotes} new notes</span>}
                            {b.summary && <span className="block text-xs text-fg-subtle">{b.summary}</span>}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}

              {data.openQuestions.length > 0 && (
                <Section title="Open questions" icon="flag">
                  <NoteList notes={data.openQuestions} icon="flag" tone="text-st-hold" onOpenBrainstorm={onOpenBrainstorm} plain />
                </Section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const Section = ({ title, icon, children }: { title: string; icon: IconName; children: ReactNode }) => (
  <section className="mb-8">
    <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold text-fg-muted">
      <Icon name={icon} size={13} />
      {title}
    </h2>
    {children}
  </section>
);

const TaskList = ({
  tasks,
  now,
  onOpenTask,
  className = "",
}: {
  tasks: DigestTask[];
  now: number;
  onOpenTask: (id: number) => void;
  className?: string;
}) =>
  tasks.length ? (
    <ul className={`flex flex-col gap-1 ${className}`}>
      {tasks.map((t) => (
        <li key={t.id}>
          <button
            type="button"
            onClick={() => onOpenTask(t.id)}
            className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-line/[0.04]"
          >
            <span className="mt-0.5 shrink-0">
              <TaskStatusIcon status={t.status} size={13} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="text-sm">{t.title}</span>
              <span className="ml-2 text-2xs text-fg-faint">
                {[
                  `#${t.id}`,
                  t.status !== "done" && t.activitiesTotal ? `${t.activitiesDone}/${t.activitiesTotal}` : null,
                  t.workSeconds ? formatSeconds(t.workSeconds) : null,
                  t.tokens ? `${formatTokens(t.tokens)} tokens` : null,
                  timeAgo(t.updatedAt, now),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {t.summary && t.status === "done" && <span className="line-clamp-2 block text-xs text-fg-subtle">{t.summary}</span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  ) : null;

const NoteList = ({
  title,
  icon,
  tone,
  notes,
  onOpenBrainstorm,
  plain = false,
}: {
  title?: string;
  icon: IconName;
  tone: string;
  notes: DigestNote[];
  onOpenBrainstorm: (id: number) => void;
  plain?: boolean;
}) =>
  notes.length ? (
    <div className={plain ? "" : "mt-3 pl-[23px]"}>
      {title && <h3 className={`mb-1 text-2xs font-semibold uppercase tracking-wider ${tone}`}>{title}</h3>}
      <ul className="flex flex-col gap-1">
        {notes.map((n, i) => (
          <li key={i} className="flex items-start gap-2 text-sm text-fg-muted">
            <Icon name={icon} size={12} className={`mt-1 shrink-0 ${tone}`} />
            <span className="min-w-0 flex-1">
              {n.text}
              {n.source === "brainstorm" && (
                <button type="button" className="ml-2 text-2xs text-fg-faint hover:text-fg-muted hover:underline" onClick={() => onOpenBrainstorm(n.sourceId)}>
                  {n.sourceTitle || `brainstorm #${n.sourceId}`}
                </button>
              )}
              {n.source === "page" && <span className="ml-2 text-2xs text-fg-faint">{n.sourceTitle}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  ) : null;
