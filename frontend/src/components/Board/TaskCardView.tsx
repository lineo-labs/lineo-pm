import { formatSeconds, isLive, timeAgo } from "../../lib/format";
import type { Agent, Label, TaskCard } from "../../lib/types";
import { Avatar } from "../ui/Avatar";
import { Icon } from "../ui/Icon";
import { LabelChips } from "../ui/LabelChips";
import { TaskStatusIcon } from "../ui/StatusIcon";
import { TokenChip } from "../ui/TokenChip";

interface TaskCardViewProps {
  task: TaskCard;
  agents: Map<number, Agent>;
  now: number;
  onOpen: () => void;
  onAction: (action: "pause" | "resume" | "cancel" | "reopen") => void;
  onLabel?: (label: Label) => void;
  onThread?: (threadId: number) => void;
}

export const TaskCardView = ({ task, agents, now, onOpen, onAction, onLabel, onThread }: TaskCardViewProps) => {
  const members = task.agentIds.map((id) => agents.get(id)).filter((a): a is Agent => !!a);
  const working = members.some((a) => isLive(a, now));
  const author = task.createdByAgentId ? agents.get(task.createdByAgentId) : undefined;
  const pct = task.activitiesTotal ? (task.activitiesDone / task.activitiesTotal) * 100 : 0;
  const open = ["todo", "in_progress", "paused"].includes(task.status);

  return (
    <article
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      tabIndex={0}
      aria-label={task.title}
      className={`group relative cursor-pointer rounded-xl border bg-surface p-3 shadow-card transition-all duration-150 hover:-translate-y-px hover:border-line/[0.14] hover:bg-surface-2 ${
        task.waitingApproval ? "border-st-hold/40 shadow-glow" : "border-line/[0.07]"
      } ${task.status === "cancelled" ? "opacity-60" : ""}`}
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0">
          <TaskStatusIcon status={task.status} size={15} />
        </span>
        <h3 className="line-clamp-2 min-w-0 flex-1 text-sm font-medium leading-5 text-fg">{task.title}</h3>
      </div>

      {task.threadId && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onThread?.(task.threadId!);
          }}
          className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-md bg-accent/10 px-1.5 py-px text-2xs text-accent-fg transition-colors hover:bg-accent/20"
          title={`On thread “${task.threadTitle}” — click to show only its tasks`}
        >
          <Icon name="thread" size={11} />
          <span className="truncate">{task.threadTitle}</span>
        </button>
      )}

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
        {task.waitingApproval > 0 && (
          <span className="inline-flex items-center gap-1 rounded-md bg-st-hold/15 px-1.5 py-px font-medium text-st-hold">
            <Icon name="flag" size={10} />
            Waiting for you
          </span>
        )}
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

      {open && (
        <div
          className="absolute right-2 top-2 flex gap-0.5 rounded-lg border border-line/10 bg-surface-3 p-0.5 opacity-0 shadow-pop transition-opacity focus-within:opacity-100 group-hover:opacity-100"
          onClick={(e) => e.stopPropagation()}
        >
          {task.status === "paused" ? (
            <button type="button" className="btn-icon h-6 w-6 text-st-done" title="Resume" onClick={() => onAction("resume")}>
              <Icon name="play" size={12} />
            </button>
          ) : (
            <button type="button" className="btn-icon h-6 w-6" title="Pause — agents wait" onClick={() => onAction("pause")}>
              <Icon name="pause" size={13} />
            </button>
          )}
          <button
            type="button"
            className="btn-icon h-6 w-6 hover:text-st-danger"
            title="Stop — agents stop working on it"
            onClick={() => {
              if (confirm(`Stop “${task.title}”? Its agents will stop working on it.`)) onAction("cancel");
            }}
          >
            <Icon name="stop" size={12} />
          </button>
        </div>
      )}
    </article>
  );
};
