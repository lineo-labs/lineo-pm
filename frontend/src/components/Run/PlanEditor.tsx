import { useEffect, useState } from "react";

import { createActivity, deleteActivity, reorderActivities, updateActivity } from "../../lib/api";
import { STATUS_LABEL, STATUS_TEXT, duration } from "../../lib/format";
import type { Activity, ActivityStatus, Agent, TokenCounts } from "../../lib/types";
import { Avatar } from "../ui/Avatar";
import { Icon } from "../ui/Icon";
import { TokenChip } from "../ui/TokenChip";
import { Menu, MenuItem } from "../ui/Menu";
import { StatusIcon } from "../ui/StatusIcon";

interface PlanEditorProps {
  taskId: number;
  version: number;
  activities: Activity[];
  agents: Agent[];
  now: number;
  addSignal: number;
  onActivitiesChange: (activities: Activity[]) => void;
  onOpenActivity: (id: number) => void;
  onError: (message: string) => void;
  onRefresh: () => Promise<void>;
  /** Tokens per activity id. */
  tokens?: Record<number, TokenCounts>;
}

const STATUSES: ActivityStatus[] = ["todo", "in_progress", "blocked", "done"];

export const PlanEditor = ({
  taskId,
  version,
  activities,
  agents,
  now,
  addSignal,
  onActivitiesChange,
  onOpenActivity,
  onError,
  onRefresh,
  tokens,
}: PlanEditorProps) => {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  // undefined: closed · null: add at the end · id: insert after that step
  const [insertAfter, setInsertAfter] = useState<number | null | undefined>(undefined);
  const [openedAtVersion] = useState(version);

  useEffect(() => {
    if (addSignal > 0) setInsertAfter(null);
  }, [addSignal]);

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (err) {
      onError(err instanceof Error ? err.message : "API error");
    }
    await onRefresh();
  };

  const drop = (targetId: number) => {
    setOverId(null);
    if (dragId == null || dragId === targetId) return setDragId(null);
    const ids = activities.map((t) => t.id).filter((id) => id !== dragId);
    ids.splice(ids.indexOf(targetId), 0, dragId);
    const map = new Map(activities.map((t) => [t.id, t]));
    onActivitiesChange(ids.map((id) => map.get(id)!));
    setDragId(null);
    run(() => reorderActivities(taskId, ids));
  };

  if (activities.length === 0 && insertAfter === undefined) {
    return (
      <div className="mx-auto mt-10 max-w-sm text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent-fg">
          <Icon name="list" size={18} />
        </div>
        <p className="text-sm font-medium">No activities yet</p>
        <p className="mt-1 text-sm text-fg-subtle">
          Add the steps you want, or let the agents break the task down themselves.
        </p>
        <button type="button" className="btn-primary mt-4" onClick={() => setInsertAfter(null)}>
          <Icon name="plus" size={14} />
          Add an activity
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <ol className="relative">
        {activities.map((task, index) => {
          const owner = task.assigneeAgentId ? byId.get(task.assigneeAgentId) : undefined;
          const proposer = task.changedBy === "agent" && task.changedByAgentId ? byId.get(task.changedByAgentId) : undefined;
          const held = task.approvalStatus === "pending";
          const fresh = task.changedAtVersion > openedAtVersion;
          const last = index === activities.length - 1;
          return (
            <li key={task.id} className="relative">
              {!last && (
                <span
                  aria-hidden="true"
                  className={`absolute left-[19px] top-8 h-[calc(100%-20px)] w-px ${
                    task.status === "done" ? "bg-st-done/30" : "bg-line/[0.08]"
                  }`}
                />
              )}
              <div
                key={`${task.id}-${task.changedAtVersion}`}
                draggable={editingId !== task.id}
                onDragStart={() => setDragId(task.id)}
                onDragEnd={() => {
                  setDragId(null);
                  setOverId(null);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (overId !== task.id) setOverId(task.id);
                }}
                onDrop={() => drop(task.id)}
                className={`group relative flex gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-line/[0.025] ${
                  dragId === task.id ? "opacity-40" : ""
                } ${overId === task.id && dragId !== task.id ? "ring-1 ring-accent/50" : ""} ${fresh ? "animate-flash" : ""} ${
                  held ? "bg-st-hold/[0.04]" : ""
                }`}
              >
                <span className="absolute -left-4 top-3 cursor-grab text-fg-faint opacity-0 transition-opacity group-hover:opacity-100">
                  <Icon name="grip" size={14} />
                </span>

                <Menu
                  trigger={({ toggle }) => (
                    <button
                      type="button"
                      onClick={toggle}
                      className="relative z-[1] mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-canvas transition-transform hover:scale-110"
                      aria-label={`Status: ${STATUS_LABEL[task.status]}. Change status`}
                      title={held ? "Waiting for your approval" : STATUS_LABEL[task.status]}
                    >
                      <StatusIcon status={task.status} held={held} />
                    </button>
                  )}
                >
                  {(close) =>
                    STATUSES.map((s) => (
                      <MenuItem
                        key={s}
                        active={s === task.status}
                        onSelect={() => {
                          close();
                          if (s !== task.status) run(() => updateActivity(taskId, task.id, { status: s }));
                        }}
                      >
                        <StatusIcon status={s} size={14} />
                        {STATUS_LABEL[s]}
                        {s === task.status && <Icon name="check" size={13} className="ml-auto text-fg-subtle" />}
                      </MenuItem>
                    ))
                  }
                </Menu>

                <div className="min-w-0 flex-1">
                  {editingId === task.id ? (
                    <StepForm
                      initial={task}
                      submitLabel="Save"
                      onCancel={() => setEditingId(null)}
                      onSubmit={(title, description, checkpoint) => {
                        setEditingId(null);
                        run(() =>
                          updateActivity(taskId, task.id, { title, description: description || null, checkpoint }),
                        );
                      }}
                    />
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-mono text-2xs tabular-nums text-fg-faint">{String(index + 1).padStart(2, "0")}</span>
                        <button
                          type="button"
                          onClick={() => onOpenActivity(task.id)}
                          title="See what the agents did"
                          className={`text-left text-sm font-medium leading-6 transition-colors hover:text-accent-fg ${
                            task.status === "done" ? "text-fg-subtle line-through decoration-fg-faint" : "text-fg"
                          }`}
                        >
                          {task.title}
                        </button>
                        {task.checkpoint && task.status !== "done" && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-px text-2xs font-medium ${
                              held ? "bg-st-hold/15 text-st-hold" : "bg-st-hold/[0.08] text-st-hold/80"
                            }`}
                            title="The agent stops before this step and waits for your approval"
                          >
                            <Icon name="flag" size={11} />
                            {held ? "Waiting for you" : task.approvalStatus === "approved" ? "Approved" : "Checkpoint"}
                          </span>
                        )}
                        {proposer && !owner && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-accent/10 px-1.5 py-px text-2xs text-accent-fg">
                            <Icon name="sparkle" size={10} />
                            by {proposer.name}
                          </span>
                        )}
                      </div>
                      {task.description && (
                        <p className="mt-0.5 whitespace-pre-wrap text-sm text-fg-subtle">{task.description}</p>
                      )}
                      {owner && (
                        <div className="mt-1.5 flex items-center gap-1.5 text-xs text-fg-muted">
                          <Avatar agent={owner} size={16} />
                          <span>{owner.name}</span>
                          {task.actualStart && (
                            <span className={`tabular-nums ${STATUS_TEXT[task.status]}`}>
                              · {duration(task.actualStart, task.actualEnd ?? new Date(now))}
                            </span>
                          )}
                          <TokenChip tokens={tokens?.[task.id]} showLineo />
                        </div>
                      )}
                      {!owner && tokens?.[task.id] && (
                        <div className="mt-1.5">
                          <TokenChip tokens={tokens[task.id]} showLineo />
                        </div>
                      )}
                      {task.result && (
                        <div className="mt-2 rounded-lg border border-st-done/15 bg-st-done/[0.05] px-3 py-2 text-sm text-fg-muted">
                          <span className="mb-0.5 block text-2xs font-semibold uppercase tracking-wider text-st-done/80">Result</span>
                          <span className="whitespace-pre-wrap">{task.result}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {editingId !== task.id && (
                  <div className="flex shrink-0 items-start gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                    <button
                      type="button"
                      className={`btn-icon ${task.checkpoint ? "text-st-hold hover:text-st-hold" : ""}`}
                      title={task.checkpoint ? "Remove checkpoint" : "Add checkpoint — agents wait for your approval"}
                      aria-pressed={task.checkpoint}
                      onClick={() => run(() => updateActivity(taskId, task.id, { checkpoint: !task.checkpoint }))}
                    >
                      <Icon name="flag" size={14} />
                    </button>
                    <button type="button" className="btn-icon" title="Edit" onClick={() => setEditingId(task.id)}>
                      <Icon name="pencil" size={13} />
                    </button>
                    <button type="button" className="btn-icon" title="Insert activity below" onClick={() => setInsertAfter(task.id)}>
                      <Icon name="plus" size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon hover:text-st-danger"
                      title="Delete activity"
                      onClick={() => {
                        if (owner && task.status === "in_progress" && !confirm(`${owner.name} is working on this activity. Delete it anyway?`))
                          return;
                        run(() => deleteActivity(taskId, task.id));
                      }}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                )}
              </div>

              {insertAfter === task.id && (
                <div className="ml-10 mt-1 mb-2 animate-fade-in">
                  <StepForm
                    submitLabel="Insert"
                    onCancel={() => setInsertAfter(undefined)}
                    onSubmit={(title, description, checkpoint) => {
                      setInsertAfter(undefined);
                      run(() => createActivity(taskId, { title, description, afterActivityId: task.id, checkpoint }));
                    }}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {insertAfter === null ? (
        <div className="ml-10 mt-2 animate-fade-in">
          <StepForm
            submitLabel="Add activity"
            onCancel={() => setInsertAfter(undefined)}
            onSubmit={(title, description, checkpoint) => {
              run(() => createActivity(taskId, { title, description, checkpoint }));
            }}
            keepOpen
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setInsertAfter(null)}
          className="ml-1 mt-2 flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm text-fg-subtle transition-colors hover:bg-line/[0.03] hover:text-fg-muted"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-md border border-dashed border-line/15">
            <Icon name="plus" size={13} />
          </span>
          Add activity
          <span className="kbd">N</span>
        </button>
      )}
    </div>
  );
};

interface StepFormProps {
  initial?: Pick<Activity, "title" | "description" | "checkpoint">;
  submitLabel: string;
  onSubmit: (title: string, description: string, checkpoint: boolean) => void;
  onCancel: () => void;
  keepOpen?: boolean;
}

const StepForm = ({ initial, submitLabel, onSubmit, onCancel, keepOpen = false }: StepFormProps) => {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [checkpoint, setCheckpoint] = useState(initial?.checkpoint ?? false);

  const submit = () => {
    if (!title.trim()) return;
    onSubmit(title.trim(), description.trim(), checkpoint);
    if (keepOpen) {
      setTitle("");
      setDescription("");
      setCheckpoint(false);
    }
  };

  return (
    <form
      className="rounded-xl border border-line/10 bg-surface-2 p-3 shadow-card"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
      }}
    >
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Activity title"
        className="w-full text-sm font-medium text-fg placeholder:text-fg-subtle focus:outline-none"
      />
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Instructions for the agent (optional)"
        rows={2}
        className="mt-1 w-full resize-none text-sm text-fg-muted placeholder:text-fg-faint focus:outline-none"
      />
      <div className="mt-2 flex items-center gap-2 border-t border-line/[0.06] pt-2.5">
        <button
          type="button"
          onClick={() => setCheckpoint((v) => !v)}
          aria-pressed={checkpoint}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors ${
            checkpoint ? "border-st-hold/40 bg-st-hold/10 text-st-hold" : "border-line/10 text-fg-subtle hover:text-fg-muted"
          }`}
          title="Agents stop before this step and wait for your approval"
        >
          <Icon name="flag" size={12} />
          Checkpoint
        </button>
        <span className="ml-auto hidden text-2xs text-fg-faint sm:block">
          <span className="kbd">Esc</span> cancel
        </span>
        <button type="button" className="btn-ghost h-7" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn-primary h-7" disabled={!title.trim()}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
};
