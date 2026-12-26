import { splitDecision } from "../../lib/decisions";
import { timeAgo } from "../../lib/format";
import type { Decision } from "../../lib/types";
import { InlineCode } from "../ui/InlineCode";

interface DecisionRowProps {
  decision: Decision;
  now: number;
  onOpen: () => void;
  /** Where it was written: useful in the whole list, noise on Home. */
  showSource?: boolean;
}

/** A decision with its why under it. */
export const DecisionRow = ({ decision, now, onOpen, showSource = false }: DecisionRowProps) => {
  const { choice, why } = splitDecision(decision.text);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group grid w-full gap-x-6 gap-y-0.5 border-t border-line/[0.08] py-4 text-left md:grid-cols-[minmax(0,1fr)_auto]"
    >
      <span className="row-link break-words font-medium">
        <InlineCode text={choice} />
      </span>
      <time className="text-xs text-fg-subtle md:pt-0.5" dateTime={decision.createdAt.toISOString()}>
        {timeAgo(decision.createdAt, now)}
      </time>
      {why && (
        <span className="max-w-[68ch] break-words text-fg-muted md:col-start-1">
          <InlineCode text={why} />
        </span>
      )}
      {showSource && decision.sourceTitle && (
        <span className="text-xs text-fg-subtle md:col-start-1">
          {decision.sourceTitle}
          {decision.taskId != null && `, from task #${decision.taskId}`}
        </span>
      )}
    </button>
  );
};
