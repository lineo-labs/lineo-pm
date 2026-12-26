import { useEffect, useMemo, useState, type RefObject } from "react";

import { sendMessage } from "../../lib/api";
import { clockTime } from "../../lib/format";
import type { Agent, AgentEvent, Message } from "../../lib/types";
import { Avatar } from "../ui/Avatar";
import { Icon, type IconName } from "../ui/Icon";
import { Menu, MenuItem } from "../ui/Menu";

interface ActivityFeedProps {
  agents: Agent[];
  events: AgentEvent[]; // newest first
  messages: Message[];
  selectedAgentId?: number;
  onClearAgent: () => void;
}

/** Events shown before asking for the earlier ones. */
const PAGE = 40;

type Filter = "all" | "messages" | "work";

const TYPE_META: Record<string, { icon: IconName; tone: string }> = {
  tool_call: { icon: "terminal", tone: "text-fg-faint" },
  thinking: { icon: "brain", tone: "text-fg-subtle" },
  said: { icon: "message", tone: "text-fg-muted" },
  task_created: { icon: "sparkle", tone: "text-accent-fg" },
  task_joined: { icon: "bot", tone: "text-st-done" },
  task_edit: { icon: "pencil", tone: "text-accent-fg" },
  prompt: { icon: "message", tone: "text-fg" },
  takeover: { icon: "bot", tone: "text-st-progress" },
  task_reminder: { icon: "layers", tone: "text-fg-subtle" },
  tool_denied: { icon: "stop", tone: "text-st-hold" },
  task_status: { icon: "check", tone: "text-st-progress" },
  plan_edit: { icon: "pencil", tone: "text-accent-fg" },
  note: { icon: "note", tone: "text-fg-muted" },
  todos: { icon: "list", tone: "text-accent-fg" },
  stop_blocked: { icon: "alert", tone: "text-st-blocked" },
  session_start: { icon: "bot", tone: "text-st-done" },
  subagent_start: { icon: "bot", tone: "text-st-done" },
  agent_stop: { icon: "stop", tone: "text-fg-subtle" },
};

const FILTERS: [Filter, string][] = [
  ["work", "Progress"],
  ["messages", "Messages"],
  ["all", "Everything"],
];

const isWork = (e: AgentEvent) => !["tool_call", "message", "thinking", "said"].includes(e.type);

/** Everything that happened on the task, the latest last. */
export const ActivityFeed = ({ agents, events, messages, selectedAgentId, onClearAgent }: ActivityFeedProps) => {
  const byId = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const messageById = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const [filter, setFilter] = useState<Filter>("work");
  const [limit, setLimit] = useState(PAGE);
  const [openedAtId] = useState(() => events[0]?.id ?? 0);

  const matching = useMemo(
    () =>
      events
        .filter((e) => (filter === "all" ? true : filter === "messages" ? e.type === "message" : isWork(e)))
        .filter((e) => selectedAgentId == null || e.agentId === selectedAgentId),
    [events, filter, selectedAgentId],
  );
  const visible = matching.slice(0, limit).reverse();
  const selected = selectedAgentId != null ? byId.get(selectedAgentId) : undefined;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-1" role="group" aria-label="Show">
        {FILTERS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className={`rounded-md px-2 py-1 text-xs transition-colors ${filter === id ? "bg-line/[0.08] text-fg" : "text-fg-subtle hover:text-fg"}`}
          >
            {label}
          </button>
        ))}
        {selected && (
          <span className="ml-2 inline-flex items-center gap-1.5 text-xs text-fg-muted">
            Only {selected.name}
            <button type="button" onClick={onClearAgent} className="btn-icon h-6 w-6" aria-label="Show every agent">
              <Icon name="x" size={13} />
            </button>
          </span>
        )}
      </div>

      {matching.length > visible.length && (
        <button type="button" className="btn-secondary mb-4" onClick={() => setLimit((v) => v + PAGE * 3)}>
          Show earlier
        </button>
      )}
      {visible.length === 0 ? (
        <p className="text-fg-muted">Nothing here yet.</p>
      ) : (
        <ol className="flex flex-col">
          {visible.map((e, i) => {
            const prev = visible[i - 1];
            const fresh = e.id > openedAtId;
            if (e.type === "message") {
              const msg = messageById.get(Number(e.payload.message_id));
              return (
                <MessageBubble
                  key={e.id}
                  event={e}
                  message={msg}
                  from={e.agentId ? byId.get(e.agentId) : undefined}
                  to={msg?.toAgentId ? byId.get(msg.toAgentId) : undefined}
                  fresh={fresh}
                />
              );
            }
            const agent = e.agentId ? byId.get(e.agentId) : undefined;
            const grouped = prev && prev.type !== "message" && prev.agentId === e.agentId;
            return <EventRow key={e.id} event={e} agent={agent} showAuthor={!grouped} fresh={fresh} />;
          })}
        </ol>
      )}
    </div>
  );
};

const strip = (summary: string, name?: string) => {
  if (!name) return summary;
  for (const prefix of [`${name} · `, `${name} `]) if (summary.startsWith(prefix)) return summary.slice(prefix.length);
  return summary;
};

const EventRow = ({ event, agent, showAuthor, fresh }: { event: AgentEvent; agent?: Agent; showAuthor: boolean; fresh: boolean }) => {
  const meta = TYPE_META[event.type] ?? { icon: "sparkle" as IconName, tone: "text-fg-subtle" };
  const author = agent?.name ?? "You";
  const text = strip(event.summary, agent?.name ?? "human");
  const quiet = event.type === "tool_call";
  return (
    <li className={`group rounded-lg px-1.5 ${showAuthor ? "mt-2.5 first:mt-0" : ""} ${fresh ? "animate-flash" : ""}`}>
      {showAuthor && (
        <div className="mb-1 flex items-center gap-2">
          {agent ? <Avatar agent={agent} size={18} /> : <Avatar human size={18} />}
          <span className="text-xs font-medium text-fg-muted">{author}</span>
        </div>
      )}
      <div className="flex items-start gap-2 py-[3px] pl-[26px]">
        <Icon name={meta.icon} size={12} className={`mt-[3px] shrink-0 ${meta.tone}`} />
        <span className={`min-w-0 flex-1 break-words ${quiet ? "font-mono text-2xs leading-5 text-fg-subtle" : "text-sm text-fg-muted"}`}>
          {text}
        </span>
        <time className="shrink-0 text-2xs tabular-nums text-fg-faint">{clockTime(event.ts)}</time>
      </div>
    </li>
  );
};

const MessageBubble = ({ event, message, from, to, fresh }: { event: AgentEvent; message?: Message; from?: Agent; to?: Agent; fresh: boolean }) => {
  const mine = !event.agentId;
  const body = message?.body ?? event.summary.split(": ").slice(1).join(": ");
  return (
    <li className={`mt-3 flex flex-col first:mt-0 ${mine ? "items-end" : "items-start"} ${fresh ? "animate-fade-in" : ""}`}>
      <div className={`mb-1 flex items-center gap-1.5 text-2xs text-fg-subtle ${mine ? "flex-row-reverse" : ""}`}>
        {mine ? <Avatar human size={16} /> : <Avatar agent={from} size={16} />}
        <span className="font-medium text-fg-muted">{mine ? "You" : (from?.name ?? "agent")}</span>
        <span>→ {to ? to.name : "everyone"}</span>
        <span className="text-fg-faint">{clockTime(event.ts)}</span>
      </div>
      <div
        className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${
          mine ? "rounded-tr-md bg-accent-strong text-white" : "rounded-tl-md border border-line/[0.08] bg-surface-2 text-fg"
        }`}
      >
        {body}
      </div>
    </li>
  );
};

/** A message for the agents of the task: they read it on their next action. */
export const Composer = ({
  taskId,
  agents,
  onError,
  composerRef,
}: {
  taskId: number;
  agents: Agent[];
  onError: (message: string) => void;
  composerRef: RefObject<HTMLTextAreaElement>;
}) => {
  const [draft, setDraft] = useState("");
  const [target, setTarget] = useState<number | undefined>();
  const [sending, setSending] = useState(false);
  const recipient = target != null ? agents.find((a) => a.id === target) : undefined;

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft, composerRef]);

  const submit = async () => {
    if (!draft.trim() || sending) return;
    setSending(true);
    try {
      await sendMessage(taskId, draft.trim(), target);
      setDraft("");
    } catch (err) {
      onError(err instanceof Error ? err.message : "API error");
    } finally {
      setSending(false);
    }
  };

  return (
    <form
      className="group/composer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="rounded-xl border border-line/[0.12] bg-surface shadow-pop transition-colors focus-within:border-accent/50 focus-within:ring-2 focus-within:ring-accent/15">
        <textarea
          ref={composerRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          aria-label="Message the agents"
          placeholder={recipient ? `Message ${recipient.name}` : agents.length > 1 ? "Message the agents" : "Message the agent"}
          className="block w-full resize-none px-3.5 py-2.5 text-sm text-fg placeholder:text-fg-subtle focus:outline-none"
        />
        <div className={`items-center gap-2 px-2 pb-2 pt-1 ${draft || recipient ? "flex" : "hidden group-focus-within/composer:flex"}`}>
          <Menu
            up
            trigger={({ toggle }) => (
              <button
                type="button"
                onClick={toggle}
                className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-fg-muted hover:bg-line/[0.06]"
              >
                {recipient ? <Avatar agent={recipient} size={14} /> : <Icon name="layers" size={13} />}
                {recipient ? recipient.name : "Everyone"}
                <Icon name="chevronDown" size={12} />
              </button>
            )}
          >
            {(close) => (
              <>
                <MenuItem
                  active={target == null}
                  onSelect={() => {
                    setTarget(undefined);
                    close();
                  }}
                >
                  <Icon name="layers" size={14} /> Everyone
                </MenuItem>
                {agents.map((a) => (
                  <MenuItem
                    key={a.id}
                    active={a.id === target}
                    onSelect={() => {
                      setTarget(a.id);
                      close();
                    }}
                  >
                    <Avatar agent={a} size={16} />
                    <span className="truncate">{a.name}</span>
                    <span className="ml-auto font-mono text-2xs text-fg-faint">{a.key.slice(-6)}</span>
                  </MenuItem>
                ))}
              </>
            )}
          </Menu>
          <span className="ml-auto text-xs text-fg-subtle">Read on the next action</span>
          <button
            type="submit"
            disabled={!draft.trim() || sending}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-accent-strong text-white transition-all hover:brightness-110 disabled:bg-line/10 disabled:text-fg-faint"
            aria-label="Send"
          >
            <Icon name="send" size={13} />
          </button>
        </div>
      </div>
    </form>
  );
};
