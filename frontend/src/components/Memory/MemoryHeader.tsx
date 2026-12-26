import type { ReactNode } from "react";

import type { Route } from "../../App";

type Section = Extract<Route["name"], "knowledge" | "decisions" | "brainstorms" | "project">;

const TABS: [Section, string][] = [
  ["knowledge", "Pages"],
  ["decisions", "Decisions"],
  ["brainstorms", "Discussions"],
  ["project", "What agents see"],
];

/** The top of every memory page: the four ways to look at what the project knows. */
export const MemoryHeader = ({ section, onSection, actions }: { section: Section; onSection: (section: Section) => void; actions?: ReactNode }) => (
  <header>
    <h1 className="page-title">Memory</h1>
    <nav aria-label="Memory" className="scroll-thin mt-5 flex gap-6 overflow-x-auto overflow-y-hidden border-b border-line/10">
      {TABS.map(([id, label]) => (
        <button
          key={id}
          type="button"
          onClick={() => onSection(id)}
          aria-current={id === section ? "page" : undefined}
          className={`-mb-px whitespace-nowrap border-b-2 py-2 text-sm transition-colors ${
            id === section ? "border-fg font-medium text-fg" : "border-transparent text-fg-subtle hover:text-fg"
          }`}
        >
          {label}
        </button>
      ))}
    </nav>
    {actions && <div className="mt-5 flex flex-wrap items-center gap-2">{actions}</div>}
  </header>
);

export type { Section as MemorySection };
