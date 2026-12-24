import { agentTree, clockTime, duration } from "../../lib/format";
import type { Activity, Agent, AgentEvent } from "../../lib/types";
import { Avatar } from "../ui/Avatar";
import { Icon } from "../ui/Icon";

interface TimelineProps {
  agents: Agent[];
  activities: Activity[];
  events: AgentEvent[];
  now: number;
  onOpenActivity: (id: number) => void;
}

const STEPS_MIN = [1, 2, 5, 10, 15, 30, 60, 120, 240, 480, 1440];
const BAR_STYLE: Record<string, string> = {
  in_progress: "bg-st-progress/25 border-st-progress/60 text-fg",
  done: "bg-st-done/20 border-st-done/50 text-fg",
  blocked: "bg-st-blocked/25 border-st-blocked/60 text-fg",
  todo: "bg-line/10 border-line/20 text-fg-muted",
};

/** Real-time Gantt of the run: one lane per agent, one bar per activity it worked on. */
export const Timeline = ({ agents, activities, events, now, onOpenActivity }: TimelineProps) => {
  if (agents.length === 0) {
    return (
      <div className="mt-10 text-center text-sm text-fg-subtle">
        <Icon name="timeline" size={18} className="mx-auto mb-2 text-fg-faint" />
        The timeline fills in as agents work.
      </div>
    );
  }
  const rows = agentTree(agents);
  const starts = [...agents.map((a) => a.createdAt.getTime()), ...activities.flatMap((t) => (t.actualStart ? [t.actualStart.getTime()] : []))];
  const from = Math.min(...starts, now - 10 * 60 * 1000);
  const to = Math.max(now, from + 10 * 60 * 1000);
  const span = to - from;
  const pct = (time: number) => `${((Math.min(Math.max(time, from), to) - from) / span) * 100}%`;
  const stepMin = STEPS_MIN.find((m) => span / (m * 60000) <= 8) ?? 1440;
  const step = stepMin * 60000;
  const ticks: number[] = [];
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) ticks.push(t);

  return (
    <div className="rounded-xl border border-line/[0.07] bg-surface/60 p-4">
      <div className="grid grid-cols-[150px_1fr] gap-x-4">
        <div />
        <div className="relative mb-1 h-5 text-2xs tabular-nums text-fg-faint">
          {ticks.map((t) => (
            <span key={t} className="absolute -translate-x-1/2" style={{ left: pct(t) }}>
              {new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
          ))}
        </div>
        {rows.map(({ agent, depth }) => {
          const own = activities.filter((t) => t.assigneeAgentId === agent.id && t.actualStart);
          const calls = events.filter((e) => e.agentId === agent.id && e.type === "tool_call");
          return (
            <div key={agent.id} className="contents">
              <div className="flex min-w-0 items-center gap-2 py-2 text-xs text-fg-muted" style={{ paddingLeft: depth * 12 }} title={agent.key}>
                <Avatar agent={agent} size={16} />
                <span className="truncate">{agent.name}</span>
              </div>
              <div className="relative h-9 border-t border-line/[0.05]">
                {ticks.map((t) => (
                  <span key={t} className="absolute top-0 h-full border-l border-line/[0.04]" style={{ left: pct(t) }} />
                ))}
                <span
                  className="absolute top-[17px] h-px bg-line/15"
                  style={{ left: pct(agent.createdAt.getTime()), right: `calc(100% - ${pct(agent.lastSeen.getTime())})` }}
                />
                {calls.map((e) => (
                  <span key={e.id} className="absolute top-3 h-3 w-px bg-fg-subtle/50" style={{ left: pct(e.ts.getTime()) }} title={`${clockTime(e.ts)} ${e.summary}`} />
                ))}
                {own.map((t) => {
                  const end = t.actualEnd?.getTime() ?? now;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onOpenActivity(t.id)}
                      className={`absolute top-1.5 flex h-6 min-w-[8px] items-center overflow-hidden rounded-md border px-2 text-2xs font-medium transition-[filter] hover:brightness-125 ${BAR_STYLE[t.status]}`}
                      style={{ left: pct(t.actualStart!.getTime()), width: `calc(${pct(end)} - ${pct(t.actualStart!.getTime())})` }}
                      title={`${t.title} · ${duration(t.actualStart!, new Date(end))}`}
                    >
                      <span className="truncate">{t.title}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
