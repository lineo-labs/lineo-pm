import { agentTree, formatSeconds, isLive, timeAgo } from "../../lib/format";
import type { Activity, Agent, AgentTodo } from "../../lib/types";
import { Avatar } from "../ui/Avatar";
import { Icon } from "../ui/Icon";

interface AgentTreeProps {
  agents: Agent[];
  activities: Activity[];
  agentSeconds?: Record<number, number>;
  now: number;
  selectedAgentId?: number;
  onSelectAgent: (agentId?: number) => void;
  onConnect: () => void;
}

export const AgentTree = ({ agents, activities, agentSeconds, now, selectedAgentId, onSelectAgent, onConnect }: AgentTreeProps) => {
  const taskIndex = new Map(activities.map((t, i) => [t.id, { task: t, n: i + 1 }]));
  const rows = agentTree(agents);

  return (
    <section aria-label="Agents" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="panel-title">Agents</h3>
        {rows.length > 0 && <span className="text-2xs text-fg-faint">{rows.length}</span>}
      </div>

      {rows.length === 0 && (
        <div className="rounded-xl border border-dashed border-line/10 p-4 text-center">
          <div className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-line/[0.05] text-fg-subtle">
            <Icon name="bot" size={16} />
          </div>
          <p className="text-sm text-fg-muted">No agents yet</p>
          <p className="mt-0.5 text-xs text-fg-subtle">Agents join when they pick this task up.</p>
          <button type="button" className="btn-secondary mt-3 h-7 text-xs" onClick={onConnect}>
            <Icon name="plug" size={13} />
            Connect agents
          </button>
        </div>
      )}

      <ul className="flex flex-col gap-1">
        {rows.map(({ agent, depth }) => {
          const live = isLive(agent, now);
          const current = agent.currentActivityId ? taskIndex.get(agent.currentActivityId) : undefined;
          const held = activities.find((t) => t.approvalStatus === "pending" && t.approvalRequestedByAgentId === agent.id);
          const selected = agent.id === selectedAgentId;
          return (
            <li key={agent.id} className="relative" style={{ paddingLeft: depth * 16 }}>
              {depth > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 h-5 w-2.5 rounded-bl-md border-b border-l border-line/10"
                  style={{ left: depth * 16 - 10 }}
                />
              )}
              <button
                type="button"
                onClick={() => onSelectAgent(selected ? undefined : agent.id)}
                title={`${agent.key} — click to filter the activity`}
                className={`w-full rounded-xl border px-2.5 py-2 text-left transition-all ${
                  selected
                    ? "border-accent/40 bg-accent/[0.07]"
                    : held
                      ? "border-st-hold/30 bg-st-hold/[0.05] hover:border-st-hold/50"
                      : "border-transparent hover:border-line/[0.08] hover:bg-line/[0.03]"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Avatar agent={agent} size={24} live={live} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-medium">{agent.name}</span>
                      <span className="rounded bg-line/[0.06] px-1 text-2xs text-fg-subtle">{agent.kind}</span>
                      {agentSeconds?.[agent.id] ? (
                        <span className="ml-auto text-2xs tabular-nums text-fg-subtle" title="Working time on this task">
                          {formatSeconds(agentSeconds[agent.id])}
                        </span>
                      ) : null}
                    </div>
                    <div className="truncate text-xs text-fg-subtle">
                      {held ? (
                        <span className="text-st-hold">Waiting for your approval</span>
                      ) : current ? (
                        <span className="text-fg-muted">
                          #{current.n} · {current.task.title}
                        </span>
                      ) : live ? (
                        "Working"
                      ) : agent.status === "done" ? (
                        "Finished"
                      ) : (
                        "Idle"
                      )}
                      <span className="text-fg-faint"> · {timeAgo(agent.lastSeen, now)}</span>
                    </div>
                  </div>
                </div>
                {agent.todos.length > 0 && <TodoList todos={agent.todos} expanded={selected} />}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

/** The agent's own to-do list: what it intends to do next. */
const TodoList = ({ todos, expanded }: { todos: AgentTodo[]; expanded: boolean }) => {
  const done = todos.filter((t) => t.status === "completed").length;
  const current = todos.findIndex((t) => t.status === "in_progress");
  const start = Math.max(0, current === -1 ? todos.findIndex((t) => t.status === "pending") : current);
  const visible = expanded ? todos : todos.slice(start, start + 3);

  return (
    <div className="mt-2.5 pl-[34px]">
      <div className="flex items-center gap-2">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-line/[0.07]">
          <div className="h-full rounded-full bg-accent/70 transition-all duration-500" style={{ width: `${(done / todos.length) * 100}%` }} />
        </div>
        <span className="text-2xs tabular-nums text-fg-subtle">
          {done}/{todos.length}
        </span>
      </div>
      <ul className="mt-1.5 flex flex-col gap-1">
        {visible.map((todo, i) => (
          <li key={`${i}-${todo.content}`} className="flex items-start gap-1.5 text-xs leading-4">
            <TodoGlyph status={todo.status} />
            <span
              className={
                todo.status === "completed" || todo.status === "cancelled"
                  ? "text-fg-faint line-through"
                  : todo.status === "in_progress"
                    ? "text-fg"
                    : "text-fg-subtle"
              }
            >
              {todo.status === "in_progress" && todo.activeForm ? todo.activeForm : todo.content}
            </span>
          </li>
        ))}
      </ul>
      {!expanded && todos.length > visible.length && (
        <p className="mt-1 text-2xs text-fg-faint">+{todos.length - visible.length} more · select to expand</p>
      )}
    </div>
  );
};

const TodoGlyph = ({ status }: { status: AgentTodo["status"] }) => {
  if (status === "completed") return <Icon name="check" size={12} className="mt-0.5 shrink-0 text-st-done" strokeWidth={2.5} />;
  if (status === "in_progress")
    return <span className="mt-[5px] h-1.5 w-1.5 shrink-0 animate-breathe rounded-full bg-st-progress" style={{ margin: "5px 3px 0" }} />;
  if (status === "cancelled") return <Icon name="x" size={12} className="mt-0.5 shrink-0 text-fg-faint" />;
  return <span className="mt-[3px] h-2 w-2 shrink-0 rounded-full border border-fg-faint" style={{ margin: "4px 2px 0" }} />;
};
