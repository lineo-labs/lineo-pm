import type { ReactNode } from "react";

import type { Route } from "../App";
import logo from "../assets/logo-mark.svg";
import { useTheme } from "../lib/theme";
import type { TaskCard, Thread } from "../lib/types";
import { threadColumn } from "./Board/items";
import { Icon, type IconName } from "./ui/Icon";
import { Menu, MenuItem } from "./ui/Menu";

const DOCS_URL = "https://lineo-labs.github.io/lineo-pm/";
const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
const MAX_LINES = 8;

interface NavProps {
  tasks: TaskCard[];
  threads: Thread[];
  workspaces: string[];
  workspace?: string;
  /** How many things wait for the human. */
  waiting: number;
  route: Route;
  onWorkspace: (workspace?: string) => void;
  onGo: (route: Route) => void;
  onSearch: () => void;
  onConnect: () => void;
}

const MEMORY: Route["name"][] = ["knowledge", "page", "decisions", "brainstorms", "brainstorm", "project"];

/** The three places of the app; tasks and threads are reached from any of them. */
const PLACES: { route: Route; label: string; icon: IconName; active: (name: Route["name"]) => boolean }[] = [
  { route: { name: "home" }, label: "Home", icon: "home", active: (n) => n === "home" },
  { route: { name: "board" }, label: "Board", icon: "board", active: (n) => n === "board" },
  { route: { name: "knowledge" }, label: "Memory", icon: "book", active: (n) => MEMORY.includes(n) },
];

export const Sidebar = (props: NavProps) => {
  const { tasks, threads, workspaces, workspace, waiting, route, onWorkspace, onGo, onSearch, onConnect } = props;
  const [theme, toggleTheme] = useTheme();
  const lines = threads
    .filter((t) => !workspace || t.workspace === workspace)
    .filter(
      (t) =>
        !["done", "cancelled"].includes(
          threadColumn(
            t,
            tasks.filter((x) => x.threadId === t.id),
          ),
        ),
    )
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

  return (
    <div className="scroll-thin flex h-full flex-col overflow-y-auto px-3 py-4">
      <div className="flex items-center gap-2.5 px-2 pb-3">
        <img src={logo} alt="" className="h-[26px] w-[26px]" />
        <span className="text-[16px] font-semibold tracking-tight">Lineo</span>
      </div>
      <div className="pb-3">
        <WorkspaceMenu workspaces={workspaces} workspace={workspace} tasks={tasks} onWorkspace={onWorkspace} />
      </div>

      <nav aria-label="Main" className="flex flex-col gap-0.5">
        <Item icon="search" label="Search" onClick={onSearch}>
          <kbd className="kbd">{MAC ? "⌘" : "Ctrl"} K</kbd>
        </Item>
        {PLACES.map((p) => (
          <Item key={p.label} icon={p.icon} label={p.label} active={p.active(route.name)} onClick={() => onGo(p.route)}>
            {p.label === "Home" && waiting > 0 && <Waiting count={waiting} />}
          </Item>
        ))}
      </nav>

      {lines.length > 0 && (
        <nav aria-label="Lines of work" className="mt-6">
          <p className="px-2 pb-1 text-xs text-fg-subtle">Lines of work</p>
          {lines.slice(0, MAX_LINES).map((t) => {
            const active = route.name === "thread" && route.id === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onGo({ name: "thread", id: t.id })}
                aria-current={active ? "page" : undefined}
                className={`block w-full rounded-lg px-2 py-1.5 text-left text-sm leading-5 transition-colors ${
                  active ? "bg-line/[0.07] text-fg" : "text-fg-muted hover:bg-line/[0.04] hover:text-fg"
                }`}
              >
                <span className="line-clamp-2">{t.title}</span>
              </button>
            );
          })}
        </nav>
      )}

      <div className="min-h-6 flex-1" />
      <Item icon={theme === "dark" ? "sun" : "moon"} label={theme === "dark" ? "Light theme" : "Dark theme"} onClick={toggleTheme} />
      <a href={DOCS_URL} target="_blank" rel="noreferrer" className={itemClass(false)}>
        <Icon name="note" size={16} className="shrink-0" />
        <span className="flex-1">Documentation</span>
      </a>
      <Item icon="plug" label="Connect agents" onClick={onConnect} />
    </div>
  );
};

const itemClass = (active: boolean) =>
  `flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors ${
    active ? "bg-line/[0.07] font-medium text-fg" : "text-fg-muted hover:bg-line/[0.04] hover:text-fg"
  }`;

const Item = ({
  icon,
  label,
  active = false,
  onClick,
  children,
}: {
  icon: IconName;
  label: string;
  active?: boolean;
  onClick: () => void;
  children?: ReactNode;
}) => (
  <button type="button" onClick={onClick} aria-current={active ? "page" : undefined} className={itemClass(active)}>
    <Icon name={icon} size={16} className="shrink-0" />
    <span className="min-w-0 flex-1 truncate">{label}</span>
    {children}
  </button>
);

const Waiting = ({ count }: { count: number }) => (
  <span className="text-xs font-semibold tabular-nums text-st-hold" aria-label={`${count} waiting for you`}>
    {count}
  </span>
);

/** The same places at thumb's reach; what is used less is under More. */
export const MobileNav = ({ tasks, workspaces, workspace, waiting, route, onWorkspace, onGo, onSearch, onConnect }: NavProps) => {
  const [theme, toggleTheme] = useTheme();
  const cls = (active: boolean) =>
    `relative flex min-w-[60px] flex-col items-center gap-0.5 py-2 text-xs ${active ? "font-medium text-fg" : "text-fg-subtle"}`;
  return (
    <nav aria-label="Main" className="flex justify-around px-2 pb-[env(safe-area-inset-bottom)]">
      <button type="button" className={cls(false)} onClick={onSearch}>
        <Icon name="search" size={19} />
        Search
      </button>
      {PLACES.map((p) => (
        <button
          key={p.label}
          type="button"
          className={cls(p.active(route.name))}
          aria-current={p.active(route.name) ? "page" : undefined}
          onClick={() => onGo(p.route)}
        >
          <Icon name={p.icon} size={19} />
          {p.label}
          {p.label === "Home" && waiting > 0 && (
            <span className="absolute right-1.5 top-1">
              <Waiting count={waiting} />
            </span>
          )}
        </button>
      ))}
      <Menu
        align="right"
        up
        trigger={({ toggle, open }) => (
          <button type="button" className={cls(open)} onClick={toggle} aria-haspopup="menu" aria-expanded={open}>
            <Icon name="more" size={19} />
            More
          </button>
        )}
      >
        {(close) => {
          const then = (run: () => void) => () => {
            close();
            run();
          };
          return (
            <div className="w-64">
              <WorkspaceOptions workspaces={workspaces} workspace={workspace} tasks={tasks} onPick={(ws) => then(() => onWorkspace(ws))()} />
              <div className="my-1 border-t border-line/10" />
              <MenuItem onSelect={then(toggleTheme)}>
                <Icon name={theme === "dark" ? "sun" : "moon"} size={15} /> {theme === "dark" ? "Light theme" : "Dark theme"}
              </MenuItem>
              <MenuItem onSelect={then(() => window.open(DOCS_URL, "_blank", "noreferrer"))}>
                <Icon name="note" size={15} /> Documentation
              </MenuItem>
              <MenuItem onSelect={then(onConnect)}>
                <Icon name="plug" size={15} /> Connect agents
              </MenuItem>
            </div>
          );
        }}
      </Menu>
    </nav>
  );
};

interface ScopeProps {
  workspaces: string[];
  workspace?: string;
  tasks: TaskCard[];
}

const WorkspaceMenu = ({ onWorkspace, ...scope }: ScopeProps & { onWorkspace: (workspace?: string) => void }) => (
  <Menu
    trigger={({ open, toggle }) => (
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Workspace"
        className="flex w-full items-center gap-2 rounded-lg border border-line/[0.12] px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-line/[0.05]"
      >
        <span className="min-w-0 flex-1 truncate">{scope.workspace ?? "All workspaces"}</span>
        <Icon name="chevronDown" size={14} className="text-fg-subtle" />
      </button>
    )}
  >
    {(close) => (
      <div className="w-[210px]">
        <WorkspaceOptions
          {...scope}
          onPick={(ws) => {
            close();
            onWorkspace(ws);
          }}
        />
      </div>
    )}
  </Menu>
);

const WorkspaceOptions = ({ workspaces, workspace, tasks, onPick }: ScopeProps & { onPick: (workspace?: string) => void }) => {
  const open = (ws?: string) => tasks.filter((t) => (!ws || t.workspace === ws) && ["todo", "in_progress", "paused"].includes(t.status)).length;
  return (
    <div className="scroll-thin max-h-72 overflow-y-auto">
      {[undefined, ...workspaces].map((ws) => (
        <MenuItem key={ws ?? ""} active={ws === workspace} onSelect={() => onPick(ws)}>
          <span className="min-w-0 flex-1 truncate">{ws ?? "All workspaces"}</span>
          {open(ws) > 0 && (
            <span className="text-xs tabular-nums text-fg-subtle" title="Open tasks">
              {open(ws)}
            </span>
          )}
          <span className="w-3.5">{ws === workspace && <Icon name="check" size={14} />}</span>
        </MenuItem>
      ))}
      {workspaces.length === 0 && <p className="px-2 py-1 text-xs text-fg-subtle">Workspaces appear when agents connect.</p>}
    </div>
  );
};
