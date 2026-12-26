import { formatSeconds, isLive, timeAgo } from "../../lib/format";
import type { Agent, Label, TaskCard } from "../../lib/types";
import { Avatar } from "../ui/Avatar";
import { Icon } from "../ui/Icon";
import { LabelChips } from "../ui/LabelChips";
import { TaskStatusIcon } from "../ui/StatusIcon";
import { TokenChip } from "../ui/TokenChip";
import { type TaskAction, TaskActions } from "./TaskActions";

interface TaskCardViewProps {
  task: TaskCard;
  agents: Map<number, Agent>;
  now: number;
  onOpen: () => void;
  onAction: (action: TaskAction) => void;
  onLabel?: (label: Label) => void;
  /** Asks which thread to put the task on; the card can be dragged onto one too. */
  onAddToThread: () => void;
  onDrag: (dragging: boolean) => void;
  dragging: boolean;
}

export const TaskCardView = ({ task, agents, now, onOpen, onAction, onLabel, onAddToThread, onDrag, dragging }: TaskCardViewProps) => {
  const members = task.agentIds.map((id) => agents.get(id)).filter((a): a is Agent => !!a);
  const working = members.some((a) => isLive(a, now));
  const author = task.createdByAgentId ? agents.get(task.createdByAgentId) : undefined;
  const pct = task.activitiesTotal ? (task.activitiesDone / task.activitiesTotal) * 100 : 0;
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
      className={`group relative cursor-pointer rounded-xl border border-line/[0.07] bg-surface p-3 shadow-card transition-all duration-150 hover:-translate-y-px hover:border-line/[0.14] hover:bg-surface-2 ${dragging ? "opacity-40" : task.status === "cancelled" ? "opacity-60" : ""}`}
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0">
          <TaskStatusIcon status={task.status} size={15} />
        </span>
        <h3 className="line-clamp-2 min-w-0 flex-1 text-sm font-medium leading-5 text-fg">{task.title}</h3>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-2xs">
        {task.workspace && (
          <span className="inline-flex items-center gap-1 rounded-md bg-line/[0.05] px-1.5 py-px text-fg-subtle">
            <Icon name="folder" size={10} />
            {task.workspace}
          </span>
        )}
        <span className="inline-flex items-center gap-1 rounded-md bg-line/[0.05] px-1.5 py-px text-fg-subtle">
          {task.createdBy === "agent" ? <Icon name="sparkle" size={10} /> : <Icon name="pencil" size={10} />}
          {task.createdBy === "agent" ? author?.name ?? "agent" : "you"}
        </span>
        <LabelChips labels={task.labels} keys={["branch", "model", "session"]} max={4} onSelect={onLabel} />
      </div>

      {task.currentActivity && task.status === "in_progress" && (
        <p className="mt-2 flex items-center gap-1.5 truncate text-xs text-fg-muted">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-st-progress ${working ? "animate-breathe" : ""}`} />
          <span className="truncate">{task.currentActivity}</span>
        </p>
      )}
      {task.status === "done" && task.summary && <p className="mt-2 line-clamp-2 text-xs text-fg-subtle">{task.summary}</p>}

      {task.activitiesTotal > 0 && (
        <div className="mt-2.5 flex items-center gap-2">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-line/[0.07]">
            <div
              className={`h-full rounded-full transition-all duration-500 ${task.status === "done" ? "bg-st-done" : "bg-accent/80"}`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="text-2xs tabular-nums text-fg-subtle">
            {task.activitiesDone}/{task.activitiesTotal}
          </span>
        </div>
      )}

      <div className="mt-2.5 flex items-center gap-2">
        <div className="flex -space-x-1.5">
          {members.slice(0, 4).map((a) => (
            <span key={a.id} className="rounded-full ring-2 ring-surface group-hover:ring-surface-2">
              <Avatar agent={a} size={18} live={isLive(a, now)} />
            </span>
          ))}
        </div>
        {members.length > 4 && <span className="text-2xs text-fg-subtle">+{members.length - 4}</span>}
        <span className="ml-auto" />
        <TokenChip tokens={task.tokens} compact />
        {task.workSeconds > 0 && (
          <span
            className="inline-flex items-center gap-1 text-2xs tabular-nums text-fg-subtle"
            title={`Working time ${formatSeconds(task.workSeconds)} · elapsed ${formatSeconds(task.elapsedSeconds)}${
              task.agentSeconds > task.workSeconds ? ` · agent time ${formatSeconds(task.agentSeconds)}` : ""
            }`}
          >
            <Icon name="clock" size={10} />
            {formatSeconds(task.workSeconds)}
          </span>
        )}
        <span className="text-2xs text-fg-faint">{timeAgo(task.updatedAt, now)}</span>
      </div>

      {task.status !== "cancelled" && (
        <div
          className="absolute right-2 top-2 flex gap-0.5 rounded-lg border border-line/10 bg-surface-3 p-0.5 opacity-0 shadow-pop transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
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
