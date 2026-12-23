import type { ActivityStatus, TaskStatus } from "../../lib/types";

interface StatusIconProps {
  status: ActivityStatus;
  held?: boolean;
  size?: number;
}

/** Linear-style status glyph: hollow ring, progress pie, check, alert, hold. */
export const StatusIcon = ({ status, held = false, size = 16 }: StatusIconProps) => {
  const common = { width: size, height: size, viewBox: "0 0 16 16", "aria-hidden": true } as const;
  if (held) {
    return (
      <svg {...common} className="text-st-hold">
        <circle cx="8" cy="8" r="6.25" fill="currentColor" fillOpacity="0.15" stroke="currentColor" strokeWidth="1.5" />
        <path d="M6.3 5.5v5M9.7 5.5v5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  switch (status) {
    case "done":
      return (
        <svg {...common} className="text-st-done">
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="m5 8.2 2 2 4-4.2" fill="none" stroke="rgb(var(--canvas))" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "in_progress":
      return (
        <svg {...common} className="text-st-progress">
          <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 4a4 4 0 0 1 0 8z" fill="currentColor" className="origin-center animate-[spin_3s_linear_infinite]" />
        </svg>
      );
    case "blocked":
      return (
        <svg {...common} className="text-st-blocked">
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="M8 4.5v4M8 11v.01" stroke="rgb(var(--canvas))" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    default:
      return (
        <svg {...common} className="text-st-todo">
          <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.2 2" />
        </svg>
      );
  }
};

/** Glyph for a task on the board (adds paused / stopped to the activity glyphs). */
export const TaskStatusIcon = ({ status, size = 16 }: { status: TaskStatus; size?: number }) => {
  const common = { width: size, height: size, viewBox: "0 0 16 16", "aria-hidden": true } as const;
  if (status === "paused") {
    return (
      <svg {...common} className="text-st-hold">
        <circle cx="8" cy="8" r="7" fill="currentColor" fillOpacity="0.18" />
        <path d="M6.3 5.3v5.4M9.7 5.3v5.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  }
  if (status === "cancelled") {
    return (
      <svg {...common} className="text-fg-subtle">
        <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="m5.8 5.8 4.4 4.4M10.2 5.8l-4.4 4.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  return <StatusIcon status={status} size={size} />;
};
