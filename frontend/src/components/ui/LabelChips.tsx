import type { Label } from "../../lib/types";
import { Icon, type IconName } from "./Icon";

const ICON: Record<string, IconName> = { branch: "branch", model: "cpu", client: "bot", session: "terminal" };

/** "claude-opus-5-5" → "opus-5-5": keep chips short. */
export const shortValue = (label: Pick<Label, "key" | "value">) =>
  label.key === "model"
    ? label.value.replace(/^(claude|anthropic|openai|google)[-/]/, "")
    : label.key === "session"
      ? label.value.slice(0, 8)
      : label.value;

interface LabelChipsProps {
  labels: Label[];
  keys?: string[];
  max?: number;
  onSelect?: (label: Label) => void;
}

/** Compact label chips; `onSelect` makes them clickable (e.g. to filter the board). */
export const LabelChips = ({ labels, keys = ["branch", "model"], max = 3, onSelect }: LabelChipsProps) => {
  const shown = labels.filter((l) => keys.includes(l.key)).sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key));
  if (!shown.length) return null;
  const visible = shown.slice(0, max);
  return (
    <>
      {visible.map((label) => {
        const content = (
          <>
            <Icon name={ICON[label.key] ?? "layers"} size={10} />
            <span className={`max-w-[140px] truncate ${label.key === "session" ? "font-mono" : ""}`}>{shortValue(label)}</span>
          </>
        );
        const cls = `inline-flex items-center gap-1 rounded-md px-1.5 py-px text-2xs ${
          label.key === "branch" ? "bg-st-progress/10 text-st-progress/90" : "bg-line/[0.05] text-fg-subtle"
        }`;
        return onSelect ? (
          <button
            key={`${label.key}:${label.value}`}
            type="button"
            title={label.key === "session" ? `session ${label.value} — click to copy` : `${label.key}: ${label.value} — click to filter`}
            className={`${cls} hover:brightness-125`}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(label);
            }}
          >
            {content}
          </button>
        ) : (
          <span key={`${label.key}:${label.value}`} className={cls} title={`${label.key}: ${label.value} (${label.source})`}>
            {content}
          </span>
        );
      })}
      {shown.length > visible.length && <span className="text-2xs text-fg-faint">+{shown.length - visible.length}</span>}
    </>
  );
};
