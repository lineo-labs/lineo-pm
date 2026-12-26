import { useEffect, useMemo, useState } from "react";

import { addThreadNote, fetchDecisions, taskAction, updateActivity, updateThreadNote } from "../../lib/api";
import { isLive, timeAgo } from "../../lib/format";
import type { Decision, TaskCard, Thread } from "../../lib/types";
import type { BoardLive } from "../../lib/useLive";
import { boardItems } from "../Board/items";
import { DecisionRow } from "../Memory/DecisionRow";
import { Rail, countsText } from "../Threads/line";
import { Icon } from "../ui/Icon";
import { InlineCode } from "../ui/InlineCode";
import { useToast } from "../ui/Toast";
import { type Waiting, isStuck } from "./waiting";

interface HomeProps {
  live: BoardLive;
  waiting: Waiting[];
  now: number;
  workspace?: string;
  onOpenTask: (id: number) => void;
  onOpenThread: (id: number) => void;
  onOpenDecision: (decision: Decision) => void;
  onDecisions: () => void;
  onConnect: () => void;
}

const WORDS = ["Nothing is", "One thing is", "Two things are", "Three things are", "Four things are", "Five things are"];
const LATEST = 4;

/** The first screen: what waits for the human, where the work is, what was decided. */
export const Home = ({ live, waiting, now, workspace, onOpenTask, onOpenThread, onOpenDecision, onDecisions, onConnect }: HomeProps) => {
  const [decisions, setDecisions] = useState<Decision[]>([]);

  useEffect(() => {
    document.title = "Lineo";
  }, []);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchDecisions(workspace)
        .then((d) => !cancelled && setDecisions(d))
        .catch(() => undefined);
    load();
    const id = window.setInterval(load, 20000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [workspace]);

  const items = useMemo(() => boardItems(live.tasks, live.threads, workspace), [live.tasks, live.threads, workspace]);
  const lines = items.flatMap((i) => (i.kind === "thread" && i.column !== "done" && i.column !== "cancelled" ? [i] : []));
  const loose = items.flatMap((i) => (i.kind === "task" && (i.column === "todo" || i.column === "in_progress") ? [i.task] : []));
  const mine = live.tasks.filter((t) => !workspace || t.workspace === workspace);
  const running = mine.filter((t) => t.status === "in_progress" && !isStuck(t));
  const finished = mine
    .filter((t) => t.status === "done")
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .slice(0, 5);

  if (live.loading) {
    return (
      <div className="page flex flex-col gap-4">
        <div className="skeleton h-9 w-80 max-w-full" />
        <div className="skeleton h-40" />
        <div className="skeleton h-40" />
      </div>
    );
  }
  if (!mine.length && !lines.length) {
    return (
      <div className="page">
        <h1 className="page-title">Nothing here yet.</h1>
        <p className="lead mt-3">Connect an agent and give it some work. Its tasks, decisions and questions show up here by themselves.</p>
        <button type="button" className="btn-primary mt-6" onClick={onConnect}>
          <Icon name="plug" size={14} /> Connect agents
        </button>
      </div>
    );
  }

  // a task can stay in progress with nobody on it: say an agent is there only when one is
  const attended = running.some((t) => live.agents.some((a) => t.agentIds.includes(a.id) && isLive(a, now)));

  return (
    <div className="page">
      <h1 className="page-title">{WORDS[waiting.length] ?? `${waiting.length} things are`} waiting for you.</h1>
      <p className="lead mt-3">
        {running.length === 0
          ? "Nothing is in progress."
          : running.length > 3
            ? `${running.length} tasks are in progress.`
            : running.map((t, i) => (
                <span key={t.id}>
                  {i === 0
                    ? !attended
                      ? "In progress: "
                      : running.length > 1
                        ? "Agents are on "
                        : "An agent is on "
                    : i === running.length - 1
                      ? " and "
                      : ", "}
                  <a
                    className="text-fg underline-offset-4 hover:underline"
                    href={`#/${workspace ? `w/${encodeURIComponent(workspace)}/` : ""}task/${t.id}`}
                  >
                    {t.title}
                  </a>
                  {i === running.length - 1 && "."}
                </span>
              ))}
      </p>

      {waiting.length > 0 && (
        <section aria-label="Waiting for you" className="mt-9 border-b border-line/[0.08]">
          {waiting.map((w) => (
            <WaitingRow
              key={w.key}
              item={w}
              now={now}
              showWorkspace={!workspace}
              onRefresh={live.refresh}
              onOpenTask={onOpenTask}
              onOpenThread={onOpenThread}
            />
          ))}
        </section>
      )}

      {(lines.length > 0 || loose.length > 0) && (
        <section className="mt-14">
          <h2 className="font-semibold">Lines of work</h2>
          {lines.map(({ thread, tasks }) => (
            <LineOfWork
              key={thread.id}
              thread={thread}
              tasks={tasks}
              showWorkspace={!workspace}
              onOpen={() => onOpenThread(thread.id)}
              onOpenTask={onOpenTask}
            />
          ))}
          {loose.length > 0 && (
            <div className="mt-9">
              {lines.length > 0 && <h3 className="mb-1 text-sm text-fg-subtle">On no line</h3>}
              {loose.map((t) => (
                <TaskRow key={t.id} task={t} note={t.status === "todo" ? "to do" : "in progress"} onOpen={() => onOpenTask(t.id)} />
              ))}
            </div>
          )}
        </section>
      )}

      {decisions.length > 0 && (
        <section className="mt-14">
          <div className="mb-3 flex items-baseline">
            <h2 className="font-semibold">Decided lately</h2>
            <button type="button" className="ml-auto text-sm text-fg-subtle transition-colors hover:text-fg" onClick={onDecisions}>
              {decisions.length > LATEST ? `All ${decisions.length} decisions` : "All decisions"}
            </button>
          </div>
          {decisions.slice(0, LATEST).map((d, i) => (
            <DecisionRow key={`${d.source}-${d.sourceId}-${i}`} decision={d} now={now} onOpen={() => onOpenDecision(d)} />
          ))}
        </section>
      )}

      {finished.length > 0 && (
        <section className="mt-14">
          <h2 className="mb-2 font-semibold">Just finished</h2>
          {finished.map((t) => (
            <TaskRow key={t.id} task={t} note={timeAgo(t.updatedAt, now)} onOpen={() => onOpenTask(t.id)} />
          ))}
        </section>
      )}
    </div>
  );
};

const TaskRow = ({ task, note, onOpen }: { task: TaskCard; note: string; onOpen: () => void }) => (
  <button type="button" onClick={onOpen} className="flex w-full items-baseline gap-4 py-1.5 text-left text-fg-muted transition-colors hover:text-fg">
    <span className="min-w-0 flex-1 truncate">{task.title}</span>
    <span className="shrink-0 text-xs text-fg-subtle">{note}</span>
  </button>
);

const LineOfWork = ({
  thread,
  tasks,
  showWorkspace,
  onOpen,
  onOpenTask,
}: {
  thread: Thread;
  tasks: TaskCard[];
  showWorkspace: boolean;
  onOpen: () => void;
  onOpenTask: (id: number) => void;
}) => (
  <article className="relative mt-7 pl-[30px]">
    <span aria-hidden="true" className="line-drop" />
    <button type="button" onClick={onOpen} className="group block w-full text-left">
      <span className="flex flex-wrap items-baseline gap-x-4">
        <span className="row-link text-lg font-semibold tracking-tight">{thread.title}</span>
        <span className="text-xs tabular-nums text-fg-subtle md:ml-auto">
          {showWorkspace && thread.workspace ? `${thread.workspace}, ` : ""}
          {countsText(tasks)}
        </span>
      </span>
      {(thread.missing || thread.goal) && <span className="mt-1 line-clamp-2 max-w-[66ch] text-fg-muted">{thread.missing || thread.goal}</span>}
    </button>
    <div className="-ml-px mt-3">
      <Rail stops={tasks} onOpen={onOpenTask} />
    </div>
  </article>
);

const WaitingRow = ({
  item,
  now,
  showWorkspace,
  onRefresh,
  onOpenTask,
  onOpenThread,
}: {
  item: Waiting;
  now: number;
  showWorkspace: boolean;
  onRefresh: () => Promise<void> | void;
  onOpenTask: (id: number) => void;
  onOpenThread: (id: number) => void;
}) => {
  const toast = useToast();
  const [answering, setAnswering] = useState(false);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (change: () => Promise<unknown>, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await change();
      await onRefresh();
      toast(done, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "API error", "error");
    } finally {
      setBusy(false);
    }
  };
  // the answer stays on the thread as a decision: agents find it with the rest of the memory
  const reply = () =>
    item.kind === "question" &&
    answer.trim() &&
    run(async () => {
      await addThreadNote(item.thread.id, "decision", `${item.note.text} ${answer.trim()}`);
      await updateThreadNote(item.thread.id, item.note.id, { resolved: true });
    }, "Answered: it is now a decision of the thread");

  const task = item.kind === "question" ? undefined : item.task;
  const place = item.kind === "question" ? item.thread.title : (task!.threadTitle ?? task!.workspace);
  const workspace = item.kind === "question" ? item.thread.workspace : task!.workspace;
  return (
    <div className="grid grid-cols-[20px_minmax(0,1fr)] gap-x-3.5 gap-y-1 border-t border-line/[0.08] py-4 md:grid-cols-[20px_minmax(0,1fr)_auto]">
      <Icon
        name={item.kind === "question" ? "question" : item.kind === "paused" ? "pause" : "blocked"}
        size={18}
        className={`mt-[3px] ${item.kind === "blocked" ? "text-st-blocked" : "text-st-hold"}`}
      />
      <p className="break-words font-medium">
        {item.kind === "question" ? <InlineCode text={item.note.text} /> : `“${task!.title}” is ${item.kind}`}
      </p>
      <p className="col-start-2 break-words text-xs text-fg-subtle">
        {item.kind === "blocked" && `${item.activity.title}. `}
        {item.kind === "paused" && "Its agents wait until you resume it. "}
        {place && (
          <button
            type="button"
            className="text-left underline-offset-4 hover:text-fg hover:underline"
            onClick={() => (item.kind === "question" ? onOpenThread(item.thread.id) : onOpenTask(task!.id))}
          >
            {item.kind === "question" ? place : "Open the task"}
          </button>
        )}
        {showWorkspace && workspace && `, ${workspace}`}
        {item.kind === "question" && `, asked ${timeAgo(item.note.createdAt, now)}`}
      </p>
      <div className="col-start-2 mt-1.5 md:col-start-3 md:row-span-2 md:row-start-1 md:mt-0">
        {item.kind === "question" ? (
          !answering && (
            <button type="button" className="btn-secondary" onClick={() => setAnswering(true)}>
              Answer
            </button>
          )
        ) : item.kind === "paused" ? (
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(() => taskAction(task!.id, "resume"), "Resumed")}>
            Resume
          </button>
        ) : (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            title="Put the activity back to do: an agent can take it again"
            onClick={() => run(() => updateActivity(task!.id, item.activity.id, { status: "todo" }), "Unblocked: an agent can take it again")}
          >
            Unblock
          </button>
        )}
      </div>
      {answering && (
        <form
          className="col-start-2 mt-2 flex gap-2 md:col-span-2"
          onSubmit={(e) => {
            e.preventDefault();
            reply();
          }}
          onKeyDown={(e) => e.key === "Escape" && setAnswering(false)}
        >
          <input
            autoFocus
            className="field"
            aria-label="Your answer"
            placeholder="Your answer, with its why"
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
          />
          <button type="submit" className="btn-primary h-auto" disabled={busy || !answer.trim()}>
            Answer
          </button>
        </form>
      )}
    </div>
  );
};
