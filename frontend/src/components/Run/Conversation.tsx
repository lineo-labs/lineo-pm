import { useEffect, useMemo, useState } from "react";

import { fetchTaskConversation } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import type { Agent, AgentEvent, Message } from "../../lib/types";
import { Markdown } from "../ui/Markdown";

interface ConversationProps {
  taskId: number;
  agents: Agent[];
  events: AgentEvent[]; // live, newest first: a new request or reply reloads the conversation
  messages: Message[];
  now: number;
}

interface Turn {
  key: string;
  who: string;
  human: boolean;
  text: string;
  ts: Date;
}

const LATEST = 12;

/** What was said on the task: requests, replies, and the messages sent from here. */
export const Conversation = ({ taskId, agents, events, messages, now }: ConversationProps) => {
  const [said, setSaid] = useState<AgentEvent[] | null>(null);
  const [all, setAll] = useState(false);
  const latest = events.find((e) => e.type === "prompt" || e.type === "said")?.id;

  useEffect(() => {
    let cancelled = false;
    fetchTaskConversation(taskId)
      .then((data) => !cancelled && setSaid(data))
      .catch(() => !cancelled && setSaid((prev) => prev ?? []));
    return () => {
      cancelled = true;
    };
  }, [taskId, latest]);

  const turns = useMemo(() => {
    const names = new Map(agents.map((a) => [a.id, a.name]));
    const nameOf = (id?: number) => (id != null && names.get(id)) || "Agent";
    return [
      ...(said ?? []).map((e): Turn => {
        const human = e.type === "prompt";
        return {
          key: `e${e.id}`,
          human,
          who: human ? "You" : nameOf(e.agentId),
          text: String(e.payload.prompt ?? e.payload.text ?? e.summary),
          ts: e.ts,
        };
      }),
      ...messages.map((m): Turn => {
        const human = m.sender === "human";
        return { key: `m${m.id}`, human, who: human ? "You, from Lineo" : `${nameOf(m.fromAgentId)}, to Lineo`, text: m.body, ts: m.createdAt };
      }),
    ].sort((a, b) => a.ts.getTime() - b.ts.getTime());
  }, [said, messages, agents]);

  if (said === null) return <div className="skeleton h-32" />;
  if (!turns.length) return <p className="text-fg-muted">Nothing was said on this task yet.</p>;
  const shown = all ? turns : turns.slice(-LATEST);
  return (
    <div>
      {turns.length > shown.length && (
        <button type="button" className="btn-secondary mb-4" onClick={() => setAll(true)}>
          Show {turns.length - shown.length} earlier message{turns.length - shown.length === 1 ? "" : "s"}
        </button>
      )}
      <ol>
        {shown.map((t) => (
          <li key={t.key} className="border-t border-line/[0.08] py-4 first:border-t-0 first:pt-0">
            <p className="mb-1 text-xs text-fg-subtle">
              {t.who}, {timeAgo(t.ts, now)}
            </p>
            {t.human ? (
              <p className="whitespace-pre-wrap break-words font-medium">{t.text}</p>
            ) : (
              <div className="max-w-[70ch] text-fg-muted">
                <Markdown text={t.text} />
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
};
