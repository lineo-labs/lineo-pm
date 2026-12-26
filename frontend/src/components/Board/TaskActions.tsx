import type { TaskCard } from "../../lib/types";
import { Icon } from "../ui/Icon";

export type TaskAction = "pause" | "resume" | "cancel" | "reopen";

/** Pause (or resume) and stop a task. */
export const TaskActions = ({ task, onAction }: { task: TaskCard; onAction: (action: TaskAction) => void }) => (
  <>
    {task.status === "paused" ? (
      <button type="button" className="btn-icon h-6 w-6 text-st-done" title="Resume" aria-label="Resume" onClick={() => onAction("resume")}>
        <Icon name="play" size={12} />
      </button>
    ) : (
      <button type="button" className="btn-icon h-6 w-6" title="Pause — agents wait" aria-label="Pause" onClick={() => onAction("pause")}>
        <Icon name="pause" size={13} />
      </button>
    )}
    <button
      type="button"
      className="btn-icon h-6 w-6 hover:text-st-danger"
      title="Stop — agents stop working on it"
      aria-label="Stop"
      onClick={() => {
        if (confirm(`Stop “${task.title}”? Its agents will stop working on it.`)) onAction("cancel");
      }}
    >
      <Icon name="stop" size={12} />
    </button>
  </>
);
