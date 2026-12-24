import { formatTokens } from "../../lib/format";
import type { TokenCounts } from "../../lib/types";
import { Icon } from "./Icon";

/** Fresh input (what the context grew by) and output; cache reads stay in the tooltip. */
const fresh = (t: TokenCounts) => t.input + t.cacheWrite;

export const lineoShare = (t: TokenCounts) => {
  const added = fresh(t) + t.output;
  return added ? Math.min(100, Math.round(((t.lineoIn + t.lineoOut) / added) * 100)) : 0;
};

export const tokenTooltip = (t: TokenCounts, extra: string[] = []) =>
  [
    `Output ${t.output.toLocaleString()}${t.reasoning ? ` (reasoning ${t.reasoning.toLocaleString()})` : ""}`,
    `Input ${t.input.toLocaleString()} · written to cache ${t.cacheWrite.toLocaleString()}`,
    `Read from cache ${t.cacheRead.toLocaleString()} (the context re-read each turn, cheap)`,
    `Lineo ≈ ${(t.lineoIn + t.lineoOut).toLocaleString()} tokens — ${t.lineoIn.toLocaleString()} put into the context, ${t.lineoOut.toLocaleString()} written to its tools`,
    ...extra,
  ].join("\n");

/** Tokens of a task or an activity: output and fresh input, with Lineo's share. */
export const TokenChip = ({
  tokens,
  compact = false,
  showLineo = false,
  extra,
}: {
  tokens?: TokenCounts;
  compact?: boolean;
  showLineo?: boolean;
  extra?: string[];
}) => {
  if (!tokens || fresh(tokens) + tokens.output + tokens.lineoIn + tokens.lineoOut === 0) return null;
  const share = lineoShare(tokens);
  return (
    <span
      className="inline-flex items-center gap-1 rounded-md bg-line/[0.05] px-1.5 py-px text-2xs tabular-nums text-fg-subtle"
      title={tokenTooltip(tokens, extra)}
    >
      <Icon name="cpu" size={10} />
      {compact ? (
        <>{formatTokens(fresh(tokens) + tokens.output)} tokens</>
      ) : (
        <>
          {formatTokens(tokens.output)} out · {formatTokens(fresh(tokens))} in
        </>
      )}
      {showLineo && (tokens.lineoIn + tokens.lineoOut > 0) && <span className="text-accent-fg">· Lineo {share}%</span>}
    </span>
  );
};
