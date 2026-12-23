import { useEffect, useState } from "react";

import { fetchDigest, fetchDigestMarkdown, type DigestTask } from "../../lib/api";
import { TASK_STATUS_LABEL, formatSeconds, timeAgo } from "../../lib/format";
import { Icon } from "../ui/Icon";
import { StatusIcon, TaskStatusIcon } from "../ui/StatusIcon";
import { useToast } from "../ui/Toast";

interface DigestProps {
  workspace?: string;
  now: number;
  onOpenTask: (id: number) => void;
}

const PERIODS = [
  { days: 1, label: "Today" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
];

const ORDER: DigestTask["status"][] = ["done", "in_progress", "paused", "todo", "cancelled"];

/** What the agents did in a period, task by task — the work log you never had to write. */
export const Digest = ({ workspace, now, onOpenTask }: DigestProps) => {
  const toast = useToast();
  const [days, setDays] = useState(1);
  const [tasks, setTasks] = useState<DigestTask[] | null>(null);

  useEffect(() => {
    setTasks(null);
    fetchDigest(days, workspace)
      .then(setTasks)
      .catch((err) => {
        toast(err instanceof Error ? err.message : "API error", "error");
        setTasks([]);
      });
  }, [days, workspace, toast]);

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

  const finished = tasks?.filter((t) => t.status === "done").length ?? 0;
  const activitiesDone = tasks?.reduce((n, t) => n + t.activities.filter((a) => a.status === "done").length, 0) ?? 0;
  const agents = new Set(tasks?.flatMap((t) => t.agents) ?? []);
  const workSeconds = tasks?.reduce((n, t) => n + t.workSeconds, 0) ?? 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line/[0.06] px-6 py-4">
        <div className="min-w-0">
          <h1 className="text-[15px] font-semibold tracking-tight">Digest{workspace ? ` · ${workspace}` : ""}</h1>
          <p className="mt-0.5 text-xs text-fg-subtle">What the agents did, task by task — the work log you never had to write.</p>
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
          {tasks === null ? (
            <div className="flex flex-col gap-3">
              <div className="skeleton h-16" />
              <div className="skeleton h-28" />
              <div className="skeleton h-28" />
            </div>
          ) : tasks.length === 0 ? (
            <div className="mt-16 text-center text-sm text-fg-subtle">
              <Icon name="list" size={18} className="mx-auto mb-2 text-fg-faint" />
              Nothing happened in this period.
            </div>
          ) : (
            <>
              <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  [finished, "tasks finished"],
                  [activitiesDone, "activities done"],
                  [formatSeconds(workSeconds), "working time"],
                  [agents.size, `agent${agents.size === 1 ? "" : "s"} involved`],
                ].map(([value, label]) => (
                  <div key={label as string} className="rounded-xl border border-line/[0.07] bg-surface/60 px-4 py-3">
                    <div className="text-xl font-semibold tabular-nums">{value}</div>
                    <div className="text-xs text-fg-subtle">{label}</div>
                  </div>
                ))}
              </div>

              {ORDER.map((status) => {
                const group = tasks.filter((t) => t.status === status);
                if (!group.length) return null;
                return (
                  <section key={status} className="mb-8">
                    <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold text-fg-muted">
                      <TaskStatusIcon status={status} size={14} />
                      {TASK_STATUS_LABEL[status]}
                      <span className="font-normal text-fg-faint">{group.length}</span>
                    </h2>
                    <ol className="flex flex-col gap-3">
                      {group.map((t) => (
                        <li key={t.id}>
                          <button
                            type="button"
                            onClick={() => onOpenTask(t.id)}
                            className="w-full rounded-xl border border-line/[0.07] bg-surface/60 p-4 text-left transition-colors hover:border-line/[0.14] hover:bg-surface-2"
                          >
                            <div className="flex items-start gap-2">
                              <h3 className="min-w-0 flex-1 text-sm font-medium">{t.title}</h3>
                              <span className="shrink-0 text-2xs text-fg-faint">{timeAgo(t.updatedAt, now)}</span>
                            </div>
                            <p className="mt-1 text-2xs text-fg-subtle">
                              {[
                                t.workspace,
                                t.agents.join(", "),
                                t.workSeconds ? `${formatSeconds(t.workSeconds)} working` : null,
                                t.createdBy === "human" ? "written by you" : "started by an agent",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                            {t.summary && <p className="mt-2 text-sm text-fg-muted">{t.summary}</p>}
                            {t.requests.length > 0 && (
                              <p className="mt-2 line-clamp-2 border-l-2 border-line/10 pl-2 text-xs italic text-fg-subtle">“{t.requests[0]}”</p>
                            )}
                            {t.activities.length > 0 && (
                              <ul className="mt-3 flex flex-col gap-1">
                                {t.activities.map((a, i) => (
                                  <li key={i} className="flex items-start gap-2 text-xs">
                                    <span className="mt-0.5 shrink-0">
                                      <StatusIcon status={a.status} size={12} />
                                    </span>
                                    <span className={a.status === "done" ? "text-fg-muted" : "text-fg-subtle"}>
                                      {a.title}
                                      {a.result && <span className="text-fg-subtle"> — {a.result}</span>}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </button>
                        </li>
                      ))}
                    </ol>
                  </section>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
