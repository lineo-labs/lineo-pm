import { useEffect, useState } from "react";

import { fetchDecisions } from "../../lib/api";
import type { Decision } from "../../lib/types";
import { useToast } from "../ui/Toast";
import { DecisionRow } from "./DecisionRow";
import { MemoryHeader, type MemorySection } from "./MemoryHeader";

interface DecisionListProps {
  workspace?: string;
  now: number;
  onOpen: (decision: Decision) => void;
  onSection: (section: MemorySection) => void;
}

/** Every decision that still holds, with its why, wherever it was written. */
export const DecisionList = ({ workspace, now, onOpen, onSection }: DecisionListProps) => {
  const toast = useToast();
  const [items, setItems] = useState<Decision[] | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    document.title = "Decisions · Lineo";
    let cancelled = false;
    const load = () =>
      fetchDecisions(workspace)
        .then((data) => !cancelled && setItems(data))
        .catch((err) => {
          if (cancelled) return;
          toast(err instanceof Error ? err.message : "API error", "error");
          setItems((prev) => prev ?? []);
        });
    load();
    const id = window.setInterval(load, 20000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [workspace, toast]);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (items ?? []).filter((d) => {
    const text = `${d.text} ${d.sourceTitle ?? ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });

  return (
    <div className="page">
      <MemoryHeader
        section="decisions"
        onSection={onSection}
        actions={
          <input
            className="field max-w-xs"
            aria-label="Filter decisions"
            placeholder="Filter decisions"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        }
      />
      <div className="mt-6">
        {items === null ? (
          <div className="skeleton h-40" />
        ) : shown.length ? (
          shown.map((d, i) => <DecisionRow key={`${d.source}-${d.sourceId}-${i}`} decision={d} now={now} onOpen={() => onOpen(d)} showSource />)
        ) : (
          <p className="text-fg-muted">
            {words.length ? "No decision matches." : "No decisions yet. Agents write them down, with their why, as they finish tasks."}
          </p>
        )}
      </div>
    </div>
  );
};
