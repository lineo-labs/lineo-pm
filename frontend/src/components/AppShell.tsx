import { useEffect, useRef, type ReactNode } from "react";

interface AppShellProps {
  sidebar: ReactNode;
  /** Navigation of small screens. */
  bottom: ReactNode;
  main: ReactNode;
  /** Changes with the page: a new one starts from its top. */
  scrollKey: string;
}

export const AppShell = ({ sidebar, bottom, main, scrollKey }: AppShellProps) => {
  const scroller = useRef<HTMLElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [scrollKey]);
  return (
    <div className="flex h-dvh min-h-0 flex-col bg-canvas md:flex-row">
      <aside aria-label="Navigation" className="hidden w-[236px] shrink-0 flex-col border-r border-line/[0.08] md:flex">
        {sidebar}
      </aside>
      <main ref={scroller} className="scroll-thin flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
        {main}
      </main>
      <div className="shrink-0 border-t border-line/[0.08] md:hidden">{bottom}</div>
    </div>
  );
};
