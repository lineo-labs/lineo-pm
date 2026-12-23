import { useState } from "react";

import { Icon } from "../ui/Icon";

// The backend address agents talk to (the UI may be served by Vite on another port).
const origin = () => import.meta.env.VITE_PUBLIC_API_ORIGIN ?? "http://localhost:8000";

export const ConnectAgents = () => {
  const [copied, setCopied] = useState(false);
  const url = origin();
  const prompt = `Connect this repository to Lineo: read ${url}/setup and follow the instructions.`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable: the text is selectable */
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <ol className="flex flex-col gap-4">
        <Step n={1} title="Paste this to your agent, in the repository it works on">
          <div className="flex items-start gap-3 rounded-xl border border-line/10 bg-canvas p-3">
            <code className="flex-1 whitespace-pre-wrap font-mono text-xs leading-5 text-fg">{prompt}</code>
            <button type="button" onClick={copy} className="btn-secondary h-7 shrink-0 px-2 text-xs">
              <Icon name={copied ? "check" : "copy"} size={13} />
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="mt-2 text-xs text-fg-subtle">
            Same message for every agent — Claude Code, opencode, Cursor, Codex or any MCP client. The agent recognizes itself and
            installs the right integration, then asks you to restart the session.
          </p>
        </Step>
        <Step n={2} title="Restart the session">
          <p className="text-sm text-fg-muted">Approve the Lineo MCP server (and hooks, if asked) when the agent starts again.</p>
        </Step>
        <Step n={3} title="Give it work">
          <p className="text-sm text-fg-muted">
            Every piece of work becomes a task on the board, with its activities. Tasks you write on the board are picked up too.
          </p>
        </Step>
      </ol>

      <details className="group rounded-xl border border-line/[0.07] bg-surface-2/50 px-4 py-3 text-sm">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-fg-muted">
          <Icon name="chevronRight" size={13} className="transition-transform group-open:rotate-90" />
          Manual setup
        </summary>
        <p className="mt-3 text-xs text-fg-muted">
          Open <a className="text-accent-fg hover:underline" href={`${url}/setup`} target="_blank" rel="noreferrer">{url}/setup</a> — the
          same instructions the agent reads, with a section for each client.
        </p>
      </details>
    </div>
  );
};

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
  <li className="flex gap-3">
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/15 text-xs font-semibold text-accent-fg">{n}</span>
    <div className="min-w-0 flex-1">
      <p className="mb-2 text-sm font-medium">{title}</p>
      {children}
    </div>
  </li>
);
