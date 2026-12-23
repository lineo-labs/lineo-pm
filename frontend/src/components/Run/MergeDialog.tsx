import { useEffect, useState } from "react";

import { fetchBoard, fetchSimilarTasks, mergeTask } from "../../lib/api";
import type { Task, TaskCard } from "../../lib/types";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { TaskStatusIcon } from "../ui/StatusIcon";

interface MergeDialogProps {
  task: Task;
  open: boolean;
  onClose: () => void;
  onMerged: (into: number) => void;
  onError: (message: string) => void;
}

/** Merge a duplicate task into another one: activities, history, messages and agents move over. */
export const MergeDialog = ({ task, open, onClose, onMerged, onError }: MergeDialogProps) => {
  const [similar, setSimilar] = useState<TaskCard[]>([]);
  const [others, setOthers] = useState<TaskCard[]>([]);
  const [target, setTarget] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTarget(null);
    Promise.all([fetchSimilarTasks(task.id), fetchBoard()])
      .then(([sim, board]) => {
        setSimilar(sim);
        const ids = new Set(sim.map((t) => t.id));
        setOthers(
          board.filter(
            (t) => t.id !== task.id && !ids.has(t.id) && !["done", "cancelled"].includes(t.status) && (!task.workspace || t.workspace === task.workspace),
          ),
        );
        if (sim[0]) setTarget(sim[0].id);
      })
      .catch((err) => onError(err instanceof Error ? err.message : "API error"));
    // onError is recreated on every render of the parent: don't refetch because of it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task.id, task.workspace]);

  const Row = ({ t, hint }: { t: TaskCard; hint?: string }) => (
    <label
      className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm transition-colors ${
        target === t.id ? "border-accent/50 bg-accent/[0.07]" : "border-line/[0.07] hover:bg-line/[0.03]"
      }`}
    >
      <input type="radio" name="merge-target" checked={target === t.id} onChange={() => setTarget(t.id)} className="accent-[rgb(var(--accent))]" />
      <TaskStatusIcon status={t.status} size={14} />
      <span className="min-w-0 flex-1 truncate">{t.title}</span>
      {hint && <span className="rounded bg-accent/10 px-1.5 text-2xs text-accent-fg">{hint}</span>}
      <span className="text-2xs tabular-nums text-fg-subtle">
        {t.activitiesDone}/{t.activitiesTotal}
      </span>
    </label>
  );

  return (
    <Modal open={open} onClose={onClose} title="Merge into another task" description={`“${task.title}” will be merged and removed.`} width={560}>
      <div className="flex flex-col gap-3">
        {similar.length === 0 && others.length === 0 && <p className="text-sm text-fg-subtle">No other open task in this workspace.</p>}
        {similar.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-fg-muted">Looks like the same work</span>
            {similar.map((t) => (
              <Row key={t.id} t={t} hint="similar" />
            ))}
          </div>
        )}
        {others.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-fg-muted">Other open tasks</span>
            <div className="scroll-thin flex max-h-56 flex-col gap-1.5 overflow-y-auto">
              {others.map((t) => (
                <Row key={t.id} t={t} />
              ))}
            </div>
          </div>
        )}
        <p className="flex items-start gap-2 text-xs text-fg-subtle">
          <Icon name="alert" size={13} className="mt-0.5 shrink-0" />
          Activities are appended to the target, and history, messages and agents move with them.
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={target == null || busy}
            onClick={async () => {
              if (target == null) return;
              setBusy(true);
              try {
                await mergeTask(task.id, target);
                onMerged(target);
              } catch (err) {
                onError(err instanceof Error ? err.message : "API error");
              } finally {
                setBusy(false);
              }
            }}
          >
            Merge
          </button>
        </div>
      </div>
    </Modal>
  );
};
