import type { ReactNode } from "react";

/** A state said with a dot and a word; `tone` is a text color class. */
export const StateLabel = ({ tone, children }: { tone: string; children: ReactNode }) => (
  <p className="flex items-center gap-2 text-sm text-fg-muted">
    <span aria-hidden="true" className={`h-2 w-2 rounded-full bg-current ${tone}`} />
    {children}
  </p>
);
