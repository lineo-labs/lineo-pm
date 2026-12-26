import { useEffect, useState } from "react";

import { createActivity, deleteActivity, reorderActivities, updateActivity } from "../../lib/api";
import { STATUS_LABEL, duration } from "../../lib/format";
import type { Activity, ActivityStatus, Agent } from "../../lib/types";
import { Stop } from "../Threads/line";
import { Icon } from "../ui/Icon";
import { InlineCode } from "../ui/InlineCode";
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
      <div>
        <p className="text-fg-muted">No steps yet. Add the ones you want, or let the agents break the task down.</p>
        <button type="button" className="btn-secondary mt-3" onClick={() => setInsertAfter(null)}>
          <Icon name="plus" size={14} /> Add a step
        </button>
      </div>
    );
  }

  const lastStarted = activities.map((a) => a.status !== "todo").lastIndexOf(true);

  return (
    <div>
      <ol className="relative">
        {activities.map((task, index) => {
          const owner = task.assigneeAgentId ? byId.get(task.assigneeAgentId) : undefined;
          const fresh = task.changedAtVersion > openedAtVersion;
          const on = task.status !== "todo";
          // the line is lit as far as the last step that started
          const next = index < lastStarted;
          return (
            <li key={task.id} className="line-step relative pb-3" data-on={on || undefined} data-through={next || undefined}>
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
                className={`group relative flex gap-2.5 rounded-lg pb-1 pl-[19px] ${
                  dragId === task.id ? "opacity-40" : ""
                } ${overId === task.id && dragId !== task.id ? "ring-1 ring-accent/50" : ""} ${fresh ? "animate-flash" : ""}`}
              >
                <span className="absolute -left-5 top-1 cursor-grab text-fg-faint opacity-0 transition-opacity group-hover:opacity-100">
                  <Icon name="grip" size={14} />
                </span>

                <Menu
                  trigger={({ toggle }) => (
                    <button
                      type="button"
                      onClick={toggle}
                      className="relative z-[1] flex h-6 w-6 shrink-0 items-center justify-center transition-transform hover:scale-110"
                      aria-label={`Status: ${STATUS_LABEL[task.status]}. Change status`}
                      title={STATUS_LABEL[task.status]}
                    >
                      {task.status === "blocked" ? (
                        <span className="rounded-full bg-canvas text-st-blocked">
                          <Icon name="blocked" size={17} />
                        </span>
                      ) : (
                        <Stop status={task.status} size={task.status === "in_progress" ? 16 : 12} live={!!owner && task.status === "in_progress"} />
                      )}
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
                      onSubmit={(title, description) => {
                        setEditingId(null);
                        run(() => updateActivity(taskId, task.id, { title, description: description || null }));
                      }}
                    />
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <button
                          type="button"
                          onClick={() => onOpenActivity(task.id)}
                          title="See what the agents did"
                          className="break-words text-left font-medium underline-offset-4 hover:underline"
                        >
                          <InlineCode text={task.title} />
                        </button>
                      </div>
                      {task.description && !task.result && (
                        <p className="max-w-[68ch] whitespace-pre-wrap break-words text-sm text-fg-muted">{task.description}</p>
                      )}
                      {task.status === "blocked" && <p className="text-sm text-st-blocked">Blocked</p>}
                      {task.status === "in_progress" && owner && (
                        <p className="text-sm text-fg-subtle">
                          {owner.name}
                          {task.actualStart && `, for ${duration(task.actualStart, new Date(now))}`}
                        </p>
                      )}
                      {task.result && (
                        <p className="max-w-[68ch] whitespace-pre-wrap break-words text-sm text-fg-muted">
                          <InlineCode text={task.result} />
                        </p>
                      )}
                    </>
                  )}
                </div>

                {editingId !== task.id && (
                  <div className="on-hover flex shrink-0 items-start">
                    <button type="button" className="btn-icon" title="Edit" aria-label="Edit" onClick={() => setEditingId(task.id)}>
                      <Icon name="pencil" size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      title="Insert step below"
                      aria-label="Insert step below"
                      onClick={() => setInsertAfter(task.id)}
                    >
                      <Icon name="plus" size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon hover:text-st-danger"
                      title="Delete step"
                      aria-label="Delete step"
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
                <div className="ml-[46px] mt-1 mb-2 animate-fade-in">
                  <StepForm
                    submitLabel="Insert"
                    onCancel={() => setInsertAfter(undefined)}
                    onSubmit={(title, description) => {
                      setInsertAfter(undefined);
                      run(() => createActivity(taskId, { title, description, afterActivityId: task.id }));
                    }}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {insertAfter === null ? (
        <div className="mt-2 animate-fade-in">
          <StepForm
            submitLabel="Add"
            onCancel={() => setInsertAfter(undefined)}
            onSubmit={(title, description) => {
              run(() => createActivity(taskId, { title, description }));
            }}
            keepOpen
          />
        </div>
      ) : (
        <button type="button" onClick={() => setInsertAfter(null)} className="mt-1 text-sm text-fg-subtle transition-colors hover:text-fg">
          Add a step <span className="kbd ml-1 hidden md:inline-flex">N</span>
        </button>
      )}
    </div>
  );
};

interface StepFormProps {
  initial?: Pick<Activity, "title" | "description">;
  submitLabel: string;
  onSubmit: (title: string, description: string) => void;
  onCancel: () => void;
  keepOpen?: boolean;
}

const StepForm = ({ initial, submitLabel, onSubmit, onCancel, keepOpen = false }: StepFormProps) => {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");

  const submit = () => {
    if (!title.trim()) return;
    onSubmit(title.trim(), description.trim());
    if (keepOpen) {
      setTitle("");
      setDescription("");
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
        aria-label="Step"
        placeholder="Step"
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
