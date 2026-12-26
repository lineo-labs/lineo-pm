import type { TaskStatus, ThreadStatus } from "../../lib/types";

export const THREAD_STATUS_LABEL: Record<ThreadStatus, string> = {
  active: "Active",
  paused: "Paused",
  done: "Done",
  dropped: "Dropped",
};

export const THREAD_STATUS_TONE: Record<ThreadStatus, string> = {
  active: "bg-accent/15 text-accent-fg",
  paused: "bg-st-hold/15 text-st-hold",
  done: "bg-st-done/15 text-st-done",
  dropped: "bg-line/[0.06] text-fg-subtle",
};

/** A stop on the line: filled when done, ringed and glowing in progress, hollow when planned. */
export const Stop = ({ status, size = 12, live = false }: { status: TaskStatus; size?: number; live?: boolean }) => {
  const r = size / 2;
  if (status === "done") {
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="text-accent">
        <circle cx={r} cy={r} r={r - 1} fill="currentColor" />
      </svg>
    );
  }
  if (status === "in_progress" || status === "paused") {
    const tone = status === "paused" ? "text-st-hold" : "text-st-progress";
    return (
      <span className={`relative inline-flex ${tone}`} style={{ width: size, height: size }}>
        {live && <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-30" />}
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="relative">
          <circle cx={r} cy={r} r={r - 1} fill="rgb(var(--canvas))" stroke="currentColor" strokeWidth="2" />
          <circle cx={r} cy={r} r={r / 2.6} fill="currentColor" />
        </svg>
      </span>
    );
  }
  if (status === "cancelled") {
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="text-fg-faint">
        <circle cx={r} cy={r} r={r - 1.5} fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 2" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="text-fg-subtle">
      <circle cx={r} cy={r} r={r - 1.5} fill="rgb(var(--canvas))" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
};

/** The whole line in one row: stops joined by a track, solid up to the last done stop. */
export const MiniLine = ({ stops, compact = false }: { stops: { id: number; title: string; status: TaskStatus }[]; compact?: boolean }) => {
  if (!stops.length) return <span className="text-2xs text-fg-faint">No stops yet</span>;
  const lastDone = stops.map((s) => s.status).lastIndexOf("done");
  return (
    <div className={`flex items-center ${compact ? "flex-wrap gap-y-1.5" : ""}`}>
      {stops.map((s, i) => (
        <span key={s.id} className="flex items-center" title={`#${s.id} ${s.title} — ${s.status.replace("_", " ")}`}>
          {i > 0 && <span className={`h-0.5 ${compact ? "w-2.5" : "w-4 sm:w-6"} ${i <= lastDone ? "bg-accent" : "bg-line/15"}`} />}
          <Stop status={s.status} />
        </span>
      ))}
    </div>
  );
};

export const lineCounts = (stops: { status: TaskStatus }[]) => ({
  done: stops.filter((s) => s.status === "done").length,
  now: stops.filter((s) => s.status === "in_progress" || s.status === "paused").length,
  planned: stops.filter((s) => s.status === "todo").length,
});
