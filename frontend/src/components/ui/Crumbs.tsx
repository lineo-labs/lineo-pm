import type { ReactNode } from "react";

import { Icon } from "./Icon";

interface Crumb {
  label: string;
  onOpen?: () => void;
}

/** Where a page sits, and on the right what can be done with it. */
export const Crumbs = ({ path, children }: { path: Crumb[]; children?: ReactNode }) => (
  <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm text-fg-subtle">
      {path.map((c, i) => (
        <span key={i} className="flex min-w-0 items-center gap-1.5">
          {i > 0 && <Icon name="chevronRight" size={13} className="shrink-0" />}
          {c.onOpen ? (
            <button type="button" onClick={c.onOpen} className="truncate transition-colors hover:text-fg">
              {c.label}
            </button>
          ) : (
            <span className="truncate">{c.label}</span>
          )}
        </span>
      ))}
    </nav>
    {children && <div className="ml-auto flex items-center gap-2">{children}</div>}
  </div>
);
