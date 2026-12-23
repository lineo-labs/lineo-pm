import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

import { Icon } from "./Icon";

type Tone = "error" | "success" | "info";
interface ToastItem {
  id: number;
  tone: Tone;
  text: string;
}

const ToastContext = createContext<(text: string, tone?: Tone) => void>(() => undefined);

export const useToast = () => useContext(ToastContext);

export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((text: string, tone: Tone = "info") => {
    const id = Date.now() + Math.random();
    setItems((current) => [...current.slice(-3), { id, tone, text }]);
    window.setTimeout(() => setItems((current) => current.filter((t) => t.id !== id)), tone === "error" ? 6000 : 3000);
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[340px] flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex animate-fade-in items-start gap-2.5 rounded-xl border border-line/10 bg-surface-2 px-3.5 py-3 text-sm shadow-pop"
          >
            <span
              className={`mt-0.5 ${t.tone === "error" ? "text-st-danger" : t.tone === "success" ? "text-st-done" : "text-accent-fg"}`}
            >
              <Icon name={t.tone === "error" ? "alert" : t.tone === "success" ? "check" : "sparkle"} size={15} />
            </span>
            <span className="min-w-0 flex-1 text-fg">{t.text}</span>
            <button
              type="button"
              className="text-fg-subtle hover:text-fg"
              aria-label="Dismiss"
              onClick={() => setItems((current) => current.filter((x) => x.id !== t.id))}
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
