import type { ReactNode } from "react";

interface AppShellProps {
  sidebar: ReactNode;
  main: ReactNode;
}

export const AppShell = ({ sidebar, main }: AppShellProps) => (
  <div className="flex h-full min-h-0 bg-canvas">
    <aside aria-label="Projects" className="hidden w-[248px] shrink-0 flex-col border-r border-line/[0.06] bg-surface/60 md:flex">
      {sidebar}
    </aside>
    <main className="flex min-w-0 flex-1 flex-col">{main}</main>
  </div>
);
