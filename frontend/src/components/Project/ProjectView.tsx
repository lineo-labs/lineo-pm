import { useCallback, useEffect, useRef, useState } from "react";

import { describeProject, fetchProject } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import type { Project } from "../../lib/types";
import { Icon } from "../ui/Icon";
import { useToast } from "../ui/Toast";
import { type MapRef, parseMap } from "./parseMap";

interface ProjectViewProps {
  workspace?: string;
  workspaces: string[];
  now: number;
  onWorkspace: (workspace: string) => void;
  onOpenTask: (id: number) => void;
  onOpenThread: (id: number) => void;
  onOpenBrainstorm: (id: number) => void;
  onOpenPage: (id: number) => void;
}

const REFRESH_MS = 20000;

/** What a new session knows from its first message: the project's description and its map. */
export const ProjectView = ({ workspace, workspaces, now, onWorkspace, ...open }: ProjectViewProps) => {
  const toast = useToast();
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<string>();
  const [raw, setRaw] = useState(false);
  // only the latest request may set the state: a slow poll must not undo a save
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (!workspace) return;
    const mine = ++latest.current;
    try {
      const data = await fetchProject(workspace);
      if (mine !== latest.current) return;
      setProject(data);
      setError(undefined);
    } catch (err) {
      if (mine === latest.current) setError(err instanceof Error ? err.message : "API error");
    }
  }, [workspace]);

  useEffect(() => {
    load();
    const id = window.setInterval(load, REFRESH_MS);
    return () => {
      latest.current++;
      window.clearInterval(id);
    };
  }, [load]);

  useEffect(() => {
    document.title = "Project map · Lineo";
  }, []);

  const save = async (about: string) => {
    if (!workspace) return false;
    try {
      const saved = await describeProject(workspace, about);
      latest.current++;
      setProject(saved);
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't save", "error");
      return false;
    }
  };

  const openRef = ({ kind, id }: MapRef) =>
    ({ t: open.onOpenTask, th: open.onOpenThread, b: open.onOpenBrainstorm, p: open.onOpenPage })[kind](id);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line/[0.06] px-6 py-4">
        <div className="min-w-0">
          <h1 className="text-[15px] font-semibold tracking-tight">Project map{workspace ? ` · ${workspace}` : ""}</h1>
          <p className="mt-0.5 text-xs text-fg-subtle">What an agent knows as soon as a new session starts.</p>
        </div>
      </header>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-6">
          {!workspace ? (
            <PickWorkspace workspaces={workspaces} onWorkspace={onWorkspace} />
          ) : !project ? (
            error ? (
              <div className="mt-16 text-center text-sm text-fg-subtle">
                <p>{error}</p>
                <button type="button" className="btn-secondary mt-3" onClick={load}>
                  Retry
                </button>
              </div>
            ) : (
              <>
                <div className="skeleton h-24" />
                <div className="skeleton h-64" />
              </>
            )
          ) : (
            <>
              <Description project={project} now={now} onSave={save} />
              <section>
                <div className="mb-2 flex items-center gap-3">
                  <h2 className="panel-title">Map</h2>
                  <span className="text-2xs tabular-nums text-fg-subtle" title="Estimated tokens, and the limit the map never exceeds">
                    ~{project.mapTokens} of {project.mapBudget} tokens
                  </span>
                  <button type="button" className="btn-ghost ml-auto" aria-pressed={raw} onClick={() => setRaw(!raw)}>
                    <Icon name={raw ? "list" : "terminal"} size={13} /> {raw ? "Show as list" : "Show as the agent reads it"}
                  </button>
                </div>
                {raw ? (
                  <pre className="whitespace-pre-wrap break-words rounded-xl border border-line/[0.07] bg-surface/60 p-4 font-mono text-xs text-fg-muted">
                    {project.map}
                  </pre>
                ) : (
                  <MapList text={project.map} onOpen={openRef} />
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const PickWorkspace = ({ workspaces, onWorkspace }: { workspaces: string[]; onWorkspace: (ws: string) => void }) => (
  <div className="mx-auto mt-16 max-w-sm text-center text-sm text-fg-subtle">
    <Icon name="map" size={20} className="mx-auto mb-2 text-fg-faint" />
    {workspaces.length ? "Each workspace has its own map. Choose one:" : "Workspaces appear when agents connect."}
    <div className="mt-4 flex flex-wrap justify-center gap-2">
      {workspaces.map((ws) => (
        <button key={ws} type="button" className="btn-secondary max-w-full" onClick={() => onWorkspace(ws)}>
          <Icon name="folder" size={13} /> <span className="truncate">{ws}</span>
        </button>
      ))}
    </div>
  </div>
);

const Description = ({ project, now, onSave }: { project: Project; now: number; onSave: (about: string) => Promise<boolean> }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const length = draft?.trim().length ?? 0;
  const invalid = length === 0 || length > project.aboutLimit;

  const save = async () => {
    if (draft === null || invalid || saving) return;
    setSaving(true);
    if (await onSave(draft)) setDraft(null);
    setSaving(false);
  };

  return (
    <section>
      <div className="mb-2 flex items-center gap-3">
        <h2 className="panel-title">What this project is</h2>
        {draft === null && project.about && (
          <button type="button" className="btn-ghost ml-auto" onClick={() => setDraft(project.about ?? "")}>
            <Icon name="pencil" size={13} /> Edit
          </button>
        )}
      </div>
      {draft !== null ? (
        <>
          <textarea
            autoFocus
            aria-label="What this project is"
            className="field min-h-[90px] w-full"
            value={draft}
            placeholder="What it is and for whom, in one or two sentences."
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
              if (e.key === "Escape") setDraft(null);
            }}
          />
          <div className="mt-2 flex items-center gap-2">
            <span className={`text-2xs tabular-nums ${length > project.aboutLimit ? "text-st-danger" : "text-fg-subtle"}`}>
              {length} / {project.aboutLimit} characters
            </span>
            <button type="button" className="btn-ghost ml-auto" onClick={() => setDraft(null)}>
              Cancel
            </button>
            <button type="button" className="btn-primary" disabled={invalid || saving} onClick={save}>
              Save
            </button>
          </div>
        </>
      ) : project.about ? (
        <div className="rounded-xl border border-line/[0.07] bg-surface/60 p-4">
          <p className="break-words text-sm">{project.about}</p>
          {project.updatedAt && (
            <p className="mt-2 text-2xs text-fg-faint">
              Written by {project.updatedBy ?? "you"} {timeAgo(project.updatedAt, now)}
            </p>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setDraft("")}
          className="w-full rounded-xl border border-dashed border-line/[0.14] p-4 text-left text-sm text-fg-subtle transition-colors hover:bg-line/[0.04]"
        >
          Not described yet. Write it, or leave it to the next agent that gets to know the project.
        </button>
      )}
    </section>
  );
};

const MapList = ({ text, onOpen }: { text: string; onOpen: (ref: MapRef) => void }) => {
  const sections = parseMap(text);
  if (!sections.length)
    return <p className="rounded-xl border border-line/[0.07] bg-surface/60 p-4 text-sm text-fg-subtle">Nothing recorded yet.</p>;
  return (
    <div className="flex flex-col gap-5 rounded-xl border border-line/[0.07] bg-surface/60 p-4">
      {sections.map((section) => (
        <div key={section.title}>
          <h3 className="mb-1 text-2xs font-medium text-fg-subtle">{section.title}</h3>
          <ul>
            {section.entries.map((entry, i) => (
              <li key={i}>
                {entry.ref ? (
                  <button
                    type="button"
                    onClick={() => onOpen(entry.ref!)}
                    className="-mx-2 flex w-[calc(100%+1rem)] items-baseline gap-2.5 rounded-lg px-2 py-1 text-left text-sm transition-colors hover:bg-line/[0.05]"
                  >
                    <span className="w-10 shrink-0 font-mono text-2xs text-accent-fg">
                      {entry.ref.kind}
                      {entry.ref.id}
                    </span>
                    <span className="min-w-0 flex-1 break-words">{entry.text}</span>
                    {entry.cost && (
                      <span className="shrink-0 text-2xs tabular-nums text-fg-faint" title="Estimated tokens for an agent to open it">
                        {entry.cost}
                      </span>
                    )}
                  </button>
                ) : (
                  <p className="py-1 pl-[50px] text-xs text-fg-faint">{entry.text}</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
};
