import logo from "../assets/logo-mark.svg";
import type { Route } from "../App";
import type { Agent, TaskCard } from "../lib/types";
import { isLive } from "../lib/format";
import { Icon } from "./ui/Icon";
import { Menu, MenuItem } from "./ui/Menu";

const DOCS_URL = "https://lineo-labs.github.io/lineo-pm/";

interface SidebarProps {
  tasks: TaskCard[];
  agents: Agent[];
  workspaces: string[];
  workspace?: string;
  onWorkspace: (workspace?: string) => void;
  onBoard: () => void;
  onBrainstorms: () => void;
  onKnowledge: () => void;
  onProject: () => void;
  route: Route["name"];
  onConnect: () => void;
  now: number;
}

export const Sidebar = ({
  tasks,
  agents,
  workspaces,
  workspace,
  onWorkspace,
  onBoard,
  onBrainstorms,
  onKnowledge,
  onProject,
  route,
  onConnect,
  now,
}: SidebarProps) => {
  const open = (ws?: string) =>
    tasks.filter((t) => (ws ? t.workspace === ws : true) && ["todo", "in_progress", "paused"].includes(t.status)).length;
  const paused = tasks.filter((t) => t.status === "paused").length;
  const live = agents.filter((a) => isLive(a, now)).length;

  const Item = ({ active, onClick, icon, label, count }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string; count?: number }) => (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors ${
        active ? "bg-line/[0.07] text-fg" : "text-fg-muted hover:bg-line/[0.04] hover:text-fg"
      }`}
    >
      <span className={active ? "text-accent-fg" : "text-fg-subtle"}>{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && count > 0 && <span className="text-2xs tabular-nums text-fg-subtle">{count}</span>}
    </button>
  );

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 items-center gap-2.5 px-4">
        <img src={logo} alt="" className="h-7 w-7" />
        <span className="text-[15px] font-semibold tracking-tight">Lineo</span>
        <span className="ml-auto rounded-md border border-line/10 px-1.5 py-px text-2xs text-fg-subtle">beta</span>
      </header>

      <div className="px-2 pb-2">
        <Menu
          trigger={({ open: menuOpen, toggle }) => (
            <button
              type="button"
              onClick={toggle}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="flex w-full items-center gap-2.5 rounded-lg border border-line/[0.08] bg-surface-2/60 px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-line/[0.05]"
            >
              <span className="text-fg-subtle">
                <Icon name={workspace ? "folder" : "layers"} size={15} />
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{workspace ?? "All workspaces"}</span>
              <Icon name="chevronDown" size={13} className="text-fg-subtle" />
            </button>
          )}
        >
          {(close) => (
            <div className="scroll-thin flex max-h-80 min-w-[216px] flex-col overflow-y-auto">
              <ScopeOption
                active={!workspace}
                icon="layers"
                label="All workspaces"
                count={open()}
                onSelect={() => {
                  close();
                  onWorkspace(undefined);
                }}
              />
              {workspaces.length > 0 && <div className="my-1 border-t border-line/[0.07]" />}
              {workspaces.map((ws) => (
                <ScopeOption
                  key={ws}
                  active={workspace === ws}
                  icon="folder"
                  label={ws}
                  count={open(ws)}
                  onSelect={() => {
                    close();
                    onWorkspace(ws);
                  }}
                />
              ))}
              {workspaces.length === 0 && <p className="px-2 py-1 text-xs text-fg-faint">Workspaces appear when agents connect.</p>}
            </div>
          )}
        </Menu>
      </div>

      <nav className="flex flex-col gap-px px-2">
        <Item
          active={route === "board" || route === "task" || route === "thread"}
          onClick={onBoard}
          icon={<Icon name="layers" size={15} />}
          label="Board"
          count={open(workspace)}
        />
        <Item
          active={route === "knowledge" || route === "page"}
          onClick={onKnowledge}
          icon={<Icon name="book" size={15} />}
          label="Knowledge"
        />
        <Item
          active={route === "brainstorms" || route === "brainstorm"}
          onClick={onBrainstorms}
          icon={<Icon name="brain" size={15} />}
          label="Brainstorms"
        />
        <Item active={route === "project"} onClick={onProject} icon={<Icon name="map" size={15} />} label="Project map" />
      </nav>

      {(paused > 0 || live > 0) && (
        <div className="mx-3 mt-3 flex flex-col gap-1.5 rounded-xl border border-line/[0.07] bg-surface-2/60 p-2.5 text-xs">
          {live > 0 && (
            <span className="flex items-center gap-2 text-fg-muted">
              <span className="h-1.5 w-1.5 animate-breathe rounded-full bg-st-done" />
              {live} agent{live === 1 ? "" : "s"} working
            </span>
          )}
          {paused > 0 && (
            <span className="flex items-center gap-2 text-st-hold">
              <Icon name="pause" size={12} />
              {paused} paused
            </span>
          )}
        </div>
      )}

      <div className="flex-1" />

      <div className="px-2 pb-2">
        <a
          href={DOCS_URL}
          target="_blank"
          rel="noreferrer"
          className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-fg-muted transition-colors hover:bg-line/[0.04] hover:text-fg"
        >
          <Icon name="note" size={15} className="text-fg-subtle" />
          <span className="min-w-0 flex-1 truncate">Documentation</span>
          <Icon name="external" size={13} className="text-fg-subtle" />
        </a>
      </div>

      <footer className="border-t border-line/[0.06] p-3">
        <button type="button" className="btn-secondary w-full" onClick={onConnect}>
          <Icon name="plug" size={14} />
          Connect agents
        </button>
      </footer>
    </div>
  );
};

const ScopeOption = ({
  active,
  icon,
  label,
  count,
  onSelect,
}: {
  active: boolean;
  icon: "layers" | "folder";
  label: string;
  count: number;
  onSelect: () => void;
}) => (
  <MenuItem active={active} onSelect={onSelect}>
    <Icon name={icon} size={14} className="text-fg-subtle" />
    <span className="min-w-0 flex-1 truncate">{label}</span>
    {count > 0 && <span className="text-2xs tabular-nums text-fg-subtle">{count}</span>}
    <span className="w-3.5">{active && <Icon name="check" size={13} className="text-accent-fg" />}</span>
  </MenuItem>
);
