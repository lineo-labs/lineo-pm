import { useState } from "react";

import type { ActivityDraft } from "../../lib/api";
import { Icon } from "../ui/Icon";

interface NewTaskFormProps {
  workspaces: string[];
  defaultWorkspace?: string;
  onSubmit: (payload: { title: string; description?: string; workspace?: string; activities: ActivityDraft[] }) => Promise<void>;
  onCancel: () => void;
}

export const NewTaskForm = ({ workspaces, defaultWorkspace, onSubmit, onCancel }: NewTaskFormProps) => {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [workspace, setWorkspace] = useState(defaultWorkspace ?? "");
  const [activities, setActivities] = useState<ActivityDraft[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const addDraft = () => {
    if (!draft.trim()) return;
    setActivities((list) => [...list, { title: draft.trim(), checkpoint: false }]);
    setDraft("");
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim()) return;
        setBusy(true);
        try {
          await onSubmit({
            title: title.trim(),
            description: description.trim() || undefined,
            workspace: workspace.trim() || undefined,
            activities: draft.trim() ? [...activities, { title: draft.trim() }] : activities,
          });
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-muted">Title</span>
        <input autoFocus className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add rate limiting to the API" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-muted">Description</span>
        <textarea
          className="field resize-none"
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Context and goal for the agents. They read it when they pick the task up."
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-muted">Workspace</span>
        <input
          className="field"
          list="lineo-workspaces"
          value={workspace}
          onChange={(e) => setWorkspace(e.target.value)}
          placeholder="Repository the agents should work in (optional)"
        />
        <datalist id="lineo-workspaces">
          {workspaces.map((ws) => (
            <option key={ws} value={ws} />
          ))}
        </datalist>
      </label>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-muted">
          Activities <span className="font-normal text-fg-subtle">— optional, agents add their own</span>
        </span>
        {activities.length > 0 && (
          <ol className="flex flex-col gap-1">
            {activities.map((a, i) => (
              <li key={i} className="flex items-center gap-2 rounded-lg border border-line/[0.07] bg-surface-2 px-2.5 py-1.5 text-sm">
                <span className="font-mono text-2xs text-fg-faint">{String(i + 1).padStart(2, "0")}</span>
                <span className="min-w-0 flex-1 truncate">{a.title}</span>
                <button
                  type="button"
                  aria-pressed={a.checkpoint}
                  title="Checkpoint: agents wait for your approval before starting"
                  onClick={() => setActivities((list) => list.map((x, j) => (j === i ? { ...x, checkpoint: !x.checkpoint } : x)))}
                  className={`btn-icon h-6 w-6 ${a.checkpoint ? "text-st-hold hover:text-st-hold" : ""}`}
                >
                  <Icon name="flag" size={12} />
                </button>
                <button
                  type="button"
                  className="btn-icon h-6 w-6 hover:text-st-danger"
                  aria-label="Remove"
                  onClick={() => setActivities((list) => list.filter((_, j) => j !== i))}
                >
                  <Icon name="x" size={12} />
                </button>
              </li>
            ))}
          </ol>
        )}
        <div className="flex gap-2">
          <input
            className="field"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addDraft();
              }
            }}
            placeholder="Add an activity and press Enter"
          />
          <button type="button" className="btn-secondary" onClick={addDraft} disabled={!draft.trim()}>
            <Icon name="plus" size={14} />
          </button>
        </div>
      </div>

      <div className="mt-1 flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={!title.trim() || busy}>
          Create task
        </button>
      </div>
    </form>
  );
};
