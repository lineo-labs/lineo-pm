import { useState } from "react";

import { isLive, timeAgo } from "../../lib/format";
import type { Agent, TaskCard, Thread } from "../../lib/types";
import { Rail, countsText, lineCounts } from "../Threads/line";
import { Icon } from "../ui/Icon";
import { currentTasks } from "./items";
import { type TaskAction, TaskActions } from "./TaskActions";

interface ThreadCardViewProps {
  thread: Thread;
  tasks: TaskCard[];
  updatedAt: Date;
  agents: Map<number, Agent>;
  now: number;
  /** Only when the board shows more than one. */
  showWorkspace: boolean;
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
  showWorkspace,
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
  const agentsOf = (task: TaskCard) => task.agentIds.some((id) => agents.has(id) && isLive(agents.get(id)!, now));
  // what is left says more than what was done
  const where = open ? thread.missing || thread.goal : thread.summary || thread.goal;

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
      className={`cursor-pointer rounded-xl border bg-surface p-4 transition-colors duration-150 ${
        drop === "accept"
          ? over
            ? "border-accent bg-accent/10 ring-2 ring-accent/50"
            : "border-accent/60"
          : "border-line/[0.09] hover:border-line/[0.2]"
      } ${drop === "refuse" ? "opacity-30" : thread.status === "dropped" ? "opacity-60" : ""}`}
    >
      <h3 className="line-clamp-3 break-words font-medium leading-[22px]">{thread.title}</h3>
      {where && <p className="mt-1.5 line-clamp-2 text-sm text-fg-muted">{where}</p>}
      <div className="mt-3 pr-2">
        <Rail stops={tasks} gap={24} onOpen={onOpenTask} />
      </div>

      {current.length > 0 ? (
        <ul className="mt-3 flex flex-col gap-2 border-t border-line/[0.08] pt-3">
          {current.map((task) => {
            const blocked = task.blockedActivity && !task.currentActivity;
            return (
              <li key={task.id} onClick={(e) => e.stopPropagation()} className="flex cursor-default items-start gap-1">
                <button type="button" onClick={() => onOpenTask(task.id)} className="min-w-0 flex-1 text-left text-sm">
                  <span className="line-clamp-2 underline-offset-4 hover:underline">{task.title}</span>
                  <span
                    className={`line-clamp-1 text-xs ${blocked ? "text-st-blocked" : task.status === "paused" ? "text-st-hold" : "text-fg-subtle"}`}
                  >
                    {blocked
                      ? "Blocked"
                      : task.status === "paused"
                        ? "Paused"
                        : (task.currentActivity ?? (agentsOf(task) ? "An agent is on it" : "No agent on it"))}
                  </span>
                </button>
                <span className="flex shrink-0">
                  <TaskActions task={task} onAction={(action) => onAction(task, action)} />
                </span>
              </li>
            );
          })}
        </ul>
      ) : next ? (
        <p className="mt-2.5 truncate text-sm text-fg-muted" title={next.title}>
          <span className="text-fg-subtle">Next:</span> {next.title}
        </p>
      ) : open ? (
        <div className="mt-2.5 flex items-center gap-2 text-sm text-fg-muted">
          Nothing planned
          {counts.done > 0 && (
            <button
              type="button"
              className="btn-secondary ml-auto h-7"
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

      <p className="mt-3 truncate text-xs text-fg-subtle">
        {[
          showWorkspace ? thread.workspace : null,
          countsText(tasks),
          thread.openQuestions ? `${thread.openQuestions} open question${thread.openQuestions === 1 ? "" : "s"}` : null,
          timeAgo(updatedAt, now),
        ]
          .filter(Boolean)
          .join(", ")}
      </p>
    </article>
  );
};
