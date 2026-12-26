import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

import { Icon } from "./Icon";

type Tone = "error" | "success" | "info";
/** Something to do about what the toast says, such as undoing it. */
interface ToastAction {
  label: string;
  run: () => void;
}
interface ToastItem {
  id: number;
  tone: Tone;
  text: string;
  action?: ToastAction;
}

const ToastContext = createContext<(text: string, tone?: Tone, action?: ToastAction) => void>(() => undefined);

export const useToast = () => useContext(ToastContext);

export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((text: string, tone: Tone = "info", action?: ToastAction) => {
    const id = Date.now() + Math.random();
    setItems((current) => [...current.slice(-3), { id, tone, text, action }]);
    window.setTimeout(() => setItems((current) => current.filter((t) => t.id !== id)), action ? 8000 : tone === "error" ? 6000 : 3000);
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div
        className="pointer-events-none fixed bottom-20 right-4 z-[60] flex w-[340px] max-w-[calc(100vw-32px)] md:bottom-4 flex-col gap-2"
        aria-live="polite"
      >
        {items.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex animate-fade-in items-start gap-2.5 rounded-xl border border-line/10 bg-surface-2 px-3.5 py-3 text-sm shadow-pop"
          >
            <span className={`mt-0.5 ${t.tone === "error" ? "text-st-danger" : t.tone === "success" ? "text-st-done" : "text-accent-fg"}`}>
              <Icon name={t.tone === "error" ? "alert" : t.tone === "success" ? "check" : "sparkle"} size={15} />
            </span>
            <span className="min-w-0 flex-1 text-fg">{t.text}</span>
            {t.action && (
              <button
                type="button"
                className="shrink-0 font-medium text-accent-fg hover:underline"
                onClick={() => {
                  setItems((current) => current.filter((x) => x.id !== t.id));
                  t.action!.run();
                }}
              >
                {t.action.label}
              </button>
            )}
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
