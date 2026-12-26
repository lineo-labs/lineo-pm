import { useEffect, useRef, useState, type ReactNode } from "react";

interface MenuProps {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  /** Opens above the trigger: for the bottom of the screen. */
  up?: boolean;
}

/** Minimal popover menu: closes on outside click and Escape. */
export const Menu = ({ trigger, children, align = "left", up = false }: MenuProps) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      {trigger({ open, toggle: () => setOpen((v) => !v) })}
      {open && (
        <div
          role="menu"
          className={`absolute z-40 ${up ? "bottom-full mb-1" : "top-full mt-1"} max-w-[calc(100vw-24px)] min-w-[180px] animate-scale-in rounded-xl border border-line/10 bg-surface-2 p-1 shadow-pop ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
};

export const MenuItem = ({ onSelect, children, active = false }: { onSelect: () => void; children: ReactNode; active?: boolean }) => (
  <button
    type="button"
    role="menuitem"
    onClick={onSelect}
    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-line/[0.07] ${
      active ? "text-fg" : "text-fg-muted hover:text-fg"
    }`}
  >
    {children}
  </button>
);
