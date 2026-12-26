import type { CSSProperties } from "react";

import { TASK_STATUS_LABEL } from "../../lib/format";
import type { TaskStatus, ThreadStatus } from "../../lib/types";

export const THREAD_STATUS_LABEL: Record<ThreadStatus, string> = {
  active: "Active",
  paused: "Paused",
  done: "Done",
  dropped: "Dropped",
};

export const THREAD_STATUS_TONE: Record<ThreadStatus, string> = {
  active: "text-accent",
  paused: "text-st-hold",
  done: "text-st-done",
  dropped: "text-fg-subtle",
};

/** A stop on the line: filled when done, lit in progress, hollow when planned. */
export const Stop = ({ status, size = 12, live = false }: { status: TaskStatus; size?: number; live?: boolean }) => {
  const r = size / 2;
  if (status === "done") {
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="text-accent">
        <circle cx={r} cy={r} r={r} fill="currentColor" />
      </svg>
    );
  }
  if (status === "in_progress" || status === "paused") {
    return (
      <span className={`relative inline-flex ${status === "paused" ? "text-st-hold" : "text-accent"}`} style={{ width: size, height: size }}>
        <span className={`absolute -inset-1.5 rounded-full bg-current opacity-20 ${live ? "animate-breathe" : ""}`} />
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="relative">
          <circle cx={r} cy={r} r={r} fill="currentColor" />
          <circle cx={r} cy={r} r={r / 2.4} fill="white" />
        </svg>
      </span>
    );
  }
  if (status === "cancelled") {
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="text-fg-faint">
        <circle cx={r} cy={r} r={r - 1.5} stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 2" style={{ fill: "rgb(var(--canvas))" }} />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="text-fg-subtle">
      <circle cx={r} cy={r} r={r - 1.5} fill="rgb(var(--canvas))" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
};

const ORDER: Record<TaskStatus, number> = { done: 0, cancelled: 0, in_progress: 1, paused: 1, todo: 2 };

/** The whole line in one row, the way it was travelled: what is done, what is going on, what comes next. */
export const Rail = ({
  stops,
  onOpen,
  gap = 44,
}: {
  stops: { id: number; title: string; status: TaskStatus }[];
  onOpen?: (id: number) => void;
  /** Longest distance between two stops: they get closer when there are many. */
  gap?: number;
}) => (
  <div className="flex h-5 items-center" style={{ "--gap": `${gap}px` } as CSSProperties}>
    {[...stops]
      .sort((a, b) => ORDER[a.status] - ORDER[b.status])
      .map((s) => {
        const label = `${s.title}, ${TASK_STATUS_LABEL[s.status].toLowerCase()}`;
        const props = { className: "line-stop", title: label, "data-off": s.status === "todo" || s.status === "cancelled" || undefined };
        const dot = <Stop status={s.status} size={s.status === "in_progress" || s.status === "paused" ? 15 : 11} />;
        return onOpen ? (
          <button
            key={s.id}
            type="button"
            aria-label={label}
            onClick={(e) => {
              e.stopPropagation();
              onOpen(s.id);
            }}
            {...props}
          >
            {dot}
          </button>
        ) : (
          <span key={s.id} {...props}>
            {dot}
          </span>
        );
      })}
    {stops.length === 0 && (
      <span className="line-stop" data-off>
        <Stop status="todo" size={11} />
      </span>
    )}
  </div>
);

/** "11 tasks done, 1 now, 2 next" */
export const countsText = (stops: { status: TaskStatus }[]) => {
  const { done, now, planned } = lineCounts(stops);
  return (
    [done && `${done} task${done === 1 ? "" : "s"} done`, now && `${now} now`, planned && `${planned} next`].filter(Boolean).join(", ") ||
    "no tasks yet"
  );
};

export const lineCounts = (stops: { status: TaskStatus }[]) => ({
  done: stops.filter((s) => s.status === "done").length,
  now: stops.filter((s) => s.status === "in_progress" || s.status === "paused").length,
  planned: stops.filter((s) => s.status === "todo").length,
});
