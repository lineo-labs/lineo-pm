import { isLive, timeAgo } from "../../lib/format";
import type { Agent, TaskCard } from "../../lib/types";
import { Icon } from "../ui/Icon";
import { type TaskAction, TaskActions } from "./TaskActions";

interface TaskCardViewProps {
  task: TaskCard;
  agents: Map<number, Agent>;
  now: number;
  onOpen: () => void;
  onAction: (action: TaskAction) => void;
  /** Only when the board shows more than one. */
  showWorkspace: boolean;
  /** Asks which thread to put the task on; the card can be dragged onto one too. */
  onAddToThread: () => void;
  onDrag: (dragging: boolean) => void;
  dragging: boolean;
}

export const TaskCardView = ({ task, agents, now, onOpen, onAction, showWorkspace, onAddToThread, onDrag, dragging }: TaskCardViewProps) => {
  const members = task.agentIds.map((id) => agents.get(id)).filter((a): a is Agent => !!a);
  const working = members.some((a) => isLive(a, now));
  const blocked = task.status === "in_progress" && task.blockedActivity && !task.currentActivity;
  const open = ["todo", "in_progress", "paused"].includes(task.status);

  return (
    <article
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen()}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", `#${task.id} ${task.title}`);
        onDrag(true);
      }}
      onDragEnd={() => onDrag(false)}
      tabIndex={0}
      aria-label={task.title}
      className={`group relative cursor-pointer rounded-xl border border-line/[0.09] bg-surface p-4 transition-colors duration-150 hover:border-line/[0.2] ${dragging ? "opacity-40" : task.status === "cancelled" ? "opacity-60" : ""}`}
    >
      <h3 className="line-clamp-3 break-words font-medium leading-[22px]">{task.title}</h3>
      {blocked ? (
        <p className="mt-1.5 line-clamp-2 text-sm text-st-blocked">Blocked: {task.blockedActivity!.title}</p>
      ) : task.status === "in_progress" && task.currentActivity ? (
        <p className="mt-1.5 line-clamp-2 text-sm text-fg-muted">{task.currentActivity}</p>
      ) : (
        (task.summary || task.description) && <p className="mt-1.5 line-clamp-2 text-sm text-fg-muted">{task.summary || task.description}</p>
      )}
      <p className="mt-3 flex items-center gap-2 text-xs text-fg-subtle">
        {working && open && <span className="h-1.5 w-1.5 animate-breathe rounded-full bg-accent" title="An agent is working on it" />}
        <span className="min-w-0 truncate">
          {[
            showWorkspace ? task.workspace : null,
            task.activitiesTotal && open ? `${task.activitiesDone} of ${task.activitiesTotal} steps` : null,
            timeAgo(task.updatedAt, now),
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
      </p>

      {task.status !== "cancelled" && (
        <div
          className="absolute right-2 top-2 flex gap-0.5 rounded-lg border border-line/10 bg-surface-3 p-0.5 on-hover shadow-pop [@media(hover:none)]:static [@media(hover:none)]:mt-3 [@media(hover:none)]:w-fit [@media(hover:none)]:shadow-none"
          onClick={(e) => e.stopPropagation()}
        >
          <button type="button" className="btn-icon h-6 w-6" title="Add to a thread" aria-label="Add to a thread" onClick={onAddToThread}>
            <Icon name="thread" size={13} />
          </button>
          {open && <TaskActions task={task} onAction={onAction} />}
        </div>
      )}
    </article>
  );
};
