import { useState } from "react";

import { approveActivity, rejectActivity } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import type { Activity, Agent } from "../../lib/types";
import { Avatar } from "../ui/Avatar";
import { Icon } from "../ui/Icon";

interface ApprovalBannerProps {
  taskId: number;
  activities: Activity[];
  agents: Agent[];
  now: number;
  onDone: () => Promise<void>;
  onError: (message: string) => void;
}

/** Checkpoint activities an agent is waiting at, with approve / reject actions. */
export const ApprovalBanner = ({ taskId, activities, agents, now, onDone, onError }: ApprovalBannerProps) => {
  const waiting = activities.filter((a) => a.approvalStatus === "pending");
  if (waiting.length === 0) return null;
  const byId = new Map(agents.map((a) => [a.id, a]));

  return (
    <section aria-label="Waiting for your approval" className="flex flex-col gap-2 border-b border-line/[0.06] px-6 py-3">
      {waiting.map((activity) => (
        <ApprovalRequest
          key={activity.id}
          activity={activity}
          index={activities.indexOf(activity) + 1}
          agent={byId.get(activity.approvalRequestedByAgentId ?? -1)}
          since={activity.approvalRequestedAt ? timeAgo(activity.approvalRequestedAt, now) : ""}
          onApprove={async () => {
            try {
              await approveActivity(taskId, activity.id);
            } catch (err) {
              onError(err instanceof Error ? err.message : "API error");
            }
            await onDone();
          }}
          onReject={async (note) => {
            try {
              await rejectActivity(taskId, activity.id, note);
            } catch (err) {
              onError(err instanceof Error ? err.message : "API error");
            }
            await onDone();
          }}
        />
      ))}
    </section>
  );
};

interface ApprovalRequestProps {
  activity: Activity;
  index: number;
  agent?: Agent;
  since: string;
  onApprove: () => Promise<void>;
  onReject: (note: string) => Promise<void>;
}

const ApprovalRequest = ({ activity, index, agent, since, onApprove, onReject }: ApprovalRequestProps) => {
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };

  return (
    <div role="alert" className="animate-fade-in rounded-xl border border-st-hold/30 bg-st-hold/[0.06] p-3.5 shadow-glow">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-st-hold/15 text-st-hold">
          <Icon name="flag" size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-sm text-fg">
            {agent && <Avatar agent={agent} size={16} />}
            <span className="font-medium">{agent?.name ?? "An agent"}</span>
            <span className="text-fg-muted">wants to start</span>
            <span className="font-mono text-2xs text-fg-subtle">{String(index).padStart(2, "0")}</span>
            <span className="font-medium">{activity.title}</span>
          </p>
          {activity.description && <p className="mt-0.5 line-clamp-2 text-xs text-fg-muted">{activity.description}</p>}
          <p className="mt-0.5 text-2xs text-st-hold/70">waiting {since}</p>
        </div>
        {!rejecting && (
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => setRejecting(true)} className="btn-secondary">
              Reject…
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => act(onApprove)}
              className="btn bg-st-done text-[rgb(var(--canvas))] shadow-[inset_0_1px_0_rgb(255_255_255/0.25)] hover:brightness-110"
            >
              <Icon name="check" size={14} strokeWidth={2.25} />
              Approve
            </button>
          </div>
        )}
      </div>
      {rejecting && (
        <form
          className="mt-3 flex flex-col gap-2 pl-11"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => onReject(note.trim()));
          }}
        >
          <textarea
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Tell the agent what to do instead (optional). You can also edit the activity."
            className="field resize-none"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejecting(false)} className="btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn bg-st-danger text-white hover:brightness-110">
              Reject
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
