import { useEffect, useState } from "react";

import { fetchThreads } from "../../lib/api";
import type { Thread } from "../../lib/types";
import { Icon } from "../ui/Icon";
import { MenuItem } from "../ui/Menu";

/** Choose the thread a task goes on, or start one with it. */
export const ThreadPicker = ({
  workspace,
  statuses = "active,paused",
  onPick,
  onNew,
}: {
  workspace?: string;
  /** Comma list of the thread statuses to choose from. */
  statuses?: string;
  onPick: (thread: Thread) => void;
  onNew: () => void;
}) => {
  const [items, setItems] = useState<Thread[] | null>(null);
  const [query, setQuery] = useState("");
  useEffect(() => {
    let cancelled = false;
    fetchThreads({ workspace, status: statuses })
      .then((data) => !cancelled && setItems(data))
      .catch(() => !cancelled && setItems([]));
    return () => {
      cancelled = true;
    };
  }, [workspace, statuses]);
  const q = query.trim().toLowerCase();
  const shown = (items ?? []).filter((t) => !q || t.title.toLowerCase().includes(q) || (t.goal ?? "").toLowerCase().includes(q));
  return (
    <div>
      <input autoFocus className="field mb-1 h-8 py-1 text-xs" placeholder="Find a thread…" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="scroll-thin max-h-72 overflow-y-auto">
        {items === null ? (
          <div className="skeleton m-1 h-8" />
        ) : (
          shown.map((t) => (
            <MenuItem key={t.id} onSelect={() => onPick(t)}>
              <Icon name="thread" size={13} className="shrink-0 text-accent-fg" />
              <span className="min-w-0 flex-1 truncate">{t.title}</span>
              <span className="shrink-0 text-2xs text-fg-faint">{t.stops.length} stops</span>
            </MenuItem>
          ))
        )}
        {items !== null && shown.length === 0 && <p className="px-2 py-2 text-xs text-fg-subtle">No thread matches.</p>}
      </div>
      <div className="mt-1 border-t border-line/[0.07] pt-1">
        <MenuItem onSelect={onNew}>
          <Icon name="plus" size={13} /> New thread with this task
        </MenuItem>
      </div>
    </div>
  );
};
