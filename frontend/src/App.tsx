import { useCallback, useEffect, useState } from "react";

import { AppShell } from "./components/AppShell";
import { Board } from "./components/Board/Board";
import { BrainstormList } from "./components/Brainstorms/BrainstormList";
import { BrainstormView } from "./components/Brainstorms/BrainstormView";
import { Home } from "./components/Home/Home";
import { useWaiting } from "./components/Home/waiting";
import { KnowledgeList } from "./components/Knowledge/KnowledgeList";
import { PageView } from "./components/Knowledge/PageView";
import { DecisionList } from "./components/Memory/DecisionList";
import type { MemorySection } from "./components/Memory/MemoryHeader";
import { ProjectView } from "./components/Project/ProjectView";
import { ConnectAgents } from "./components/Run/ConnectAgents";
import { TaskView } from "./components/Run/RunView";
import { Search, decisionRoute } from "./components/Search";
import { MobileNav, Sidebar } from "./components/Sidebar";
import { ThreadView } from "./components/Threads/ThreadView";
import { Icon } from "./components/ui/Icon";
import { Modal } from "./components/ui/Modal";
import { ToastProvider } from "./components/ui/Toast";
import { useBoardLive } from "./lib/useLive";

export type Route =
  | { name: "home" }
  | { name: "board" }
  | { name: "task"; id: number }
  | { name: "brainstorms" }
  | { name: "brainstorm"; id: number }
  | { name: "thread"; id: number }
  | { name: "knowledge" }
  | { name: "page"; id: number }
  | { name: "decisions" }
  | { name: "project" };

/** Where the app is: a view inside a scope (one workspace, or all of them when undefined). */
interface Location {
  workspace?: string;
  route: Route;
}

const parseRoute = (path: string): Route => {
  if (path.startsWith("board")) return { name: "board" };
  if (path.startsWith("decisions")) return { name: "decisions" };
  if (path.startsWith("brainstorms")) return { name: "brainstorms" };
  if (path.startsWith("knowledge")) return { name: "knowledge" };
  if (path.startsWith("project")) return { name: "project" };
  const page = path.match(/^page\/(\d+)/);
  if (page) return { name: "page", id: Number(page[1]) };
  const thread = path.match(/^thread\/(\d+)/);
  if (thread) return { name: "thread", id: Number(thread[1]) };
  const brainstorm = path.match(/^brainstorm\/(\d+)/);
  if (brainstorm) return { name: "brainstorm", id: Number(brainstorm[1]) };
  const match = path.match(/^task\/(\d+)/);
  return match ? { name: "task", id: Number(match[1]) } : { name: "home" };
};

// #/w/<workspace>/<view> inside a workspace, #/<view> across all of them.
const parseHash = (): Location => {
  const path = window.location.hash.replace(/^#\/?/, "");
  const scoped = path.match(/^w\/([^/]+)\/?(.*)$/);
  if (!scoped) return { route: parseRoute(path) };
  let workspace: string;
  try {
    workspace = decodeURIComponent(scoped[1]);
  } catch {
    workspace = scoped[1];
  }
  return { workspace, route: parseRoute(scoped[2]) };
};

const routePath = (route: Route): string => (route.name === "home" ? "" : "id" in route ? `${route.name}/${route.id}` : route.name);

const buildHash = ({ workspace, route }: Location) => `#/${workspace ? `w/${encodeURIComponent(workspace)}/` : ""}${routePath(route)}`;

/** The list a detail view belongs to: where to land when its item may not be in the new scope. */
const listOf = (route: Route): Route => {
  switch (route.name) {
    case "task":
    case "thread":
      return { name: "home" };
    case "brainstorm":
      return { name: "brainstorms" };
    case "page":
      return { name: "knowledge" };
    default:
      return route;
  }
};

const useNow = (intervalMs: number) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
};

const WS_KEY = "lineo.workspace";

export const App = () => {
  const board = useBoardLive();
  const now = useNow(5000);
  const [location, setLocation] = useState<Location>(() => {
    const parsed = parseHash();
    // A bare URL reopens the last workspace used; any explicit URL wins.
    if (!parsed.workspace && parsed.route.name === "home" && !window.location.hash.replace(/^#\/?/, "")) {
      try {
        const last = window.localStorage.getItem(WS_KEY);
        if (last) {
          const restored = { workspace: last, route: parsed.route };
          window.history.replaceState(null, "", buildHash(restored));
          return restored;
        }
      } catch {
        /* storage unavailable */
      }
    }
    return parsed;
  });
  const { workspace, route } = location;
  const [connectOpen, setConnectOpen] = useState(false);

  useEffect(() => {
    const onHash = () => setLocation(parseHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    try {
      if (workspace) window.localStorage.setItem(WS_KEY, workspace);
      else window.localStorage.removeItem(WS_KEY);
    } catch {
      /* storage unavailable */
    }
  }, [workspace]);

  // Read the scope from the URL at call time, so handlers never act on a stale one.
  const go = (route: Route, ws: string | undefined = parseHash().workspace) => {
    const hash = buildHash({ workspace: ws, route });
    if (window.location.hash !== hash) window.location.hash = hash;
  };

  // Changing scope keeps the current view; a detail view falls back to its list.
  const setWorkspace = (ws?: string) => go(listOf(parseHash().route), ws);

  const openHome = () => go({ name: "home" });
  const openTask = (id: number) => go({ name: "task", id });
  const openBoard = () => go({ name: "board" });
  const openBrainstorms = () => go({ name: "brainstorms" });
  const openMemory = (name: MemorySection) => go({ name });
  const openBrainstorm = (id: number) => go({ name: "brainstorm", id });
  // the thread may have changed (or be gone) while it was open: don't wait for the next resync
  const leaveThread = () => {
    openHome();
    board.refresh();
  };
  const openThread = (id: number) => go({ name: "thread", id });
  const openKnowledge = () => go({ name: "knowledge" });
  const openPage = (id: number) => go({ name: "page", id });
  const [searching, setSearching] = useState(false);
  const closeSearch = useCallback(() => setSearching(false), []);
  const waiting = useWaiting(board.tasks, board.threads, workspace);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearching((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (route.name === "board") document.title = "Board · Lineo";
  }, [route.name]);

  const main =
    board.error && !board.tasks.length ? (
      <div className="flex flex-1 items-center justify-center p-8 text-center">
        <div className="max-w-sm">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-st-danger/10 text-st-danger">
            <Icon name="alert" size={18} />
          </div>
          <p className="text-sm font-medium">Can't reach the Lineo backend</p>
          <p className="mt-1 text-sm text-fg-subtle">{board.error}</p>
          <button type="button" className="btn-secondary mt-4" onClick={board.refresh}>
            Retry
          </button>
        </div>
      </div>
    ) : route.name === "task" ? (
      <TaskView
        key={route.id}
        taskId={route.id}
        now={now}
        onBack={openHome}
        onDeleted={leaveThread}
        onOpenTask={openTask}
        onOpenBrainstorm={openBrainstorm}
        onOpenThread={openThread}
        onOpenPage={openPage}
      />
    ) : route.name === "page" ? (
      <PageView
        key={route.id}
        pageId={route.id}
        agents={board.agents}
        now={now}
        onBack={openKnowledge}
        onOpenTask={openTask}
        onOpenBrainstorm={openBrainstorm}
      />
    ) : route.name === "project" ? (
      <ProjectView
        key={workspace}
        workspace={workspace}
        workspaces={board.workspaces}
        now={now}
        onWorkspace={setWorkspace}
        onSection={openMemory}
        onOpenTask={openTask}
        onOpenThread={openThread}
        onOpenBrainstorm={openBrainstorm}
        onOpenPage={openPage}
      />
    ) : route.name === "knowledge" ? (
      <KnowledgeList workspace={workspace} now={now} onOpen={openPage} onSection={openMemory} />
    ) : route.name === "decisions" ? (
      <DecisionList workspace={workspace} now={now} onOpen={(d) => go(decisionRoute(d))} onSection={openMemory} />
    ) : route.name === "thread" ? (
      <ThreadView
        key={route.id}
        threadId={route.id}
        boardTasks={board.tasks}
        agents={board.agents}
        now={now}
        onBack={leaveThread}
        onOpenTask={openTask}
        onOpenBrainstorm={openBrainstorm}
        onOpenPage={openPage}
      />
    ) : route.name === "brainstorm" ? (
      <BrainstormView
        key={route.id}
        brainstormId={route.id}
        agents={board.agents}
        now={now}
        onBack={openBrainstorms}
        onOpenTask={openTask}
        onOpenThread={openThread}
      />
    ) : route.name === "brainstorms" ? (
      <BrainstormList workspace={workspace} now={now} onOpen={openBrainstorm} onOpenTask={openTask} onSection={openMemory} />
    ) : route.name === "home" ? (
      <Home
        live={board}
        waiting={waiting}
        now={now}
        workspace={workspace}
        onOpenTask={openTask}
        onOpenThread={openThread}
        onOpenDecision={(d) => go(decisionRoute(d))}
        onDecisions={() => openMemory("decisions")}
        onConnect={() => setConnectOpen(true)}
      />
    ) : (
      <Board live={board} now={now} workspace={workspace} onOpenTask={openTask} onOpenThread={openThread} onConnect={() => setConnectOpen(true)} />
    );

  const nav = {
    tasks: board.tasks,
    threads: board.threads,
    workspaces: board.workspaces,
    workspace,
    waiting: waiting.length,
    route,
    onWorkspace: setWorkspace,
    onGo: (r: Route) => go(r),
    onSearch: () => setSearching(true),
    onConnect: () => setConnectOpen(true),
  };

  return (
    <ToastProvider>
      <AppShell scrollKey={buildHash(location)} sidebar={<Sidebar {...nav} />} bottom={<MobileNav {...nav} />} main={main} />
      {searching && <Search tasks={board.tasks} threads={board.threads} workspace={workspace} onGo={(r) => go(r)} onClose={closeSearch} />}
      <Modal
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
        title="Connect agents"
        description="One message for every agent: once connected, its sessions show up on the board."
        width={620}
      >
        <ConnectAgents />
      </Modal>
    </ToastProvider>
  );
};
