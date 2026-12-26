import { useState } from "react";

import { formatSeconds, isLive, timeAgo } from "../../lib/format";
import type { Agent, TaskCard, Thread } from "../../lib/types";
import { MiniLine, lineCounts } from "../Threads/line";
import { Avatar } from "../ui/Avatar";
import { Icon } from "../ui/Icon";
import { TaskStatusIcon } from "../ui/StatusIcon";
import { TokenChip } from "../ui/TokenChip";
import { currentTasks } from "./items";
import { type TaskAction, TaskActions } from "./TaskActions";

interface ThreadCardViewProps {
  thread: Thread;
  tasks: TaskCard[];
  updatedAt: Date;
  agents: Map<number, Agent>;
  now: number;
  onOpen: () => void;
  onOpenTask: (id: number) => void;
  onAction: (task: TaskCard, action: TaskAction) => void;
  onClose: () => void;
  /** While a task is dragged: whether it can be dropped here. */
  drop?: "accept" | "refuse";
  onDropTask: () => void;
}

/** A line of work on the board: where it is, its tasks as stops, and what agents are on right now. */
export const ThreadCardView = ({
  thread,
  tasks,
  updatedAt,
  agents,
  now,
  onOpen,
  onOpenTask,
  onAction,
  onClose,
  drop,
  onDropTask,
}: ThreadCardViewProps) => {
  const [over, setOver] = useState(false);
  const counts = lineCounts(tasks);
  const current = currentTasks(tasks);
  const next = tasks.find((t) => t.status === "todo");
  const open = thread.status === "active" || thread.status === "paused";
  const members = [...new Set(tasks.flatMap((t) => t.agentIds))].map((id) => agents.get(id)).filter((a): a is Agent => !!a);
  const live = members.filter((a) => isLive(a, now));
  const workSeconds = tasks.reduce((sum, t) => sum + t.workSeconds, 0);
  // what is left says more than what was done
  const where = thread.missing ? `Missing: ${thread.missing}` : thread.summary ?? thread.goal;

  return (
    <article
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen()}
      onDragOver={(e) => {
        if (drop !== "accept") return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        if (drop !== "accept") return;
        e.preventDefault();
        setOver(false);
        onDropTask();
      }}
      tabIndex={0}
      aria-label={`Thread: ${thread.title}`}
      className={`cursor-pointer rounded-xl border p-3 shadow-card transition-all duration-150 hover:-translate-y-px hover:border-accent/45 hover:bg-surface-2 ${
        drop === "accept" ? (over ? "border-accent bg-accent/10 ring-2 ring-accent/50" : "border-accent/60 bg-surface") : "border-accent/25 bg-surface"
      } ${drop === "refuse" ? "opacity-30" : thread.status === "dropped" ? "opacity-60" : ""}`}
    >
      <div className="flex items-start gap-2">
        <Icon name="thread" size={15} className="mt-0.5 shrink-0 text-accent-fg" />
        <h3 className="line-clamp-2 min-w-0 flex-1 text-sm font-medium leading-5 text-fg">{thread.title}</h3>
      </div>

      {thread.workspace && (
        <div className="mt-2 flex text-2xs">
          <span className="inline-flex min-w-0 items-center gap-1 rounded-md bg-line/[0.05] px-1.5 py-px text-fg-subtle">
            <Icon name="folder" size={10} />
            <span className="truncate">{thread.workspace}</span>
          </span>
        </div>
      )}

      {where && (
        <p className="mt-2 line-clamp-2 text-xs text-fg-subtle" title={where}>
          {where}
        </p>
      )}

      <div className="mt-2.5 flex flex-col gap-1">
        <MiniLine stops={tasks} compact />
        {tasks.length > 0 && (
          <span className="text-2xs tabular-nums text-fg-subtle">
            {counts.done} done · {counts.now} now · {counts.planned} next
          </span>
        )}
      </div>

      {(thread.brainstorms > 0 || thread.openQuestions > 0) && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-2xs text-fg-subtle">
          {thread.brainstorms > 0 && (
            <span className="inline-flex items-center gap-1">
              <Icon name="brain" size={11} /> {thread.brainstorms} brainstorm{thread.brainstorms === 1 ? "" : "s"}
            </span>
          )}
          {thread.openQuestions > 0 && (
            <span className="inline-flex items-center gap-1 text-st-hold">
              <Icon name="flag" size={11} /> {thread.openQuestions} open question{thread.openQuestions === 1 ? "" : "s"}
            </span>
          )}
        </p>
      )}

      {current.length > 0 ? (
        <ul className="mt-2.5 flex flex-col gap-1.5">
          {current.map((task) => (
            <li
              key={task.id}
              onClick={(e) => e.stopPropagation()}
              className="flex cursor-default items-start gap-1 rounded-lg bg-line/[0.04] py-1.5 pl-2 pr-1"
            >
              <button type="button" onClick={() => onOpenTask(task.id)} className="group/task flex min-w-0 flex-1 items-start gap-2 text-left">
                <span className="mt-px shrink-0">
                  <TaskStatusIcon status={task.status} size={13} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-xs text-fg group-hover/task:underline">{task.title}</span>
                  {task.currentActivity && task.status === "in_progress" && (
                    <span className="block truncate text-2xs text-fg-subtle">{task.currentActivity}</span>
                  )}
                </span>
              </button>
              <span className="flex shrink-0">
                <TaskActions task={task} onAction={(action) => onAction(task, action)} />
              </span>
            </li>
          ))}
        </ul>
      ) : next ? (
        <p className="mt-2 truncate text-xs text-fg-muted" title={next.title}>
          <span className="text-fg-subtle">Next:</span> {next.title}
        </p>
      ) : open ? (
        <div className="mt-2 flex items-center gap-2 text-xs text-st-hold">
          Nothing planned
          {counts.done > 0 && (
            <button
              type="button"
              className="btn-ghost ml-auto h-6 px-2 text-2xs"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
            >
              <Icon name="check" size={12} /> Mark done
            </button>
          )}
        </div>
      ) : null}

      <div className="mt-2.5 flex items-center gap-2">
        <div className="flex -space-x-1.5">
          {(live.length ? live : members).slice(0, 4).map((a) => (
            <span key={a.id} className="rounded-full ring-2 ring-surface">
              <Avatar agent={a} size={18} live={isLive(a, now)} />
            </span>
          ))}
        </div>
        <span className="ml-auto" />
        <TokenChip tokens={thread.tokens} compact extra={["Total of the thread's tasks"]} />
        {workSeconds > 0 && (
          <span className="inline-flex items-center gap-1 text-2xs tabular-nums text-fg-subtle" title="Working time of all its tasks">
            <Icon name="clock" size={10} />
            {formatSeconds(workSeconds)}
          </span>
        )}
        <span className="text-2xs text-fg-faint">{timeAgo(updatedAt, now)}</span>
      </div>
    </article>
  );
};
