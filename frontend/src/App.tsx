import { useEffect, useState } from "react";

import { AppShell } from "./components/AppShell";
import { Board } from "./components/Board/Board";
import { BrainstormList } from "./components/Brainstorms/BrainstormList";
import { BrainstormView } from "./components/Brainstorms/BrainstormView";
import { KnowledgeList } from "./components/Knowledge/KnowledgeList";
import { PageView } from "./components/Knowledge/PageView";
import { Digest } from "./components/Digest/Digest";
import { ConnectAgents } from "./components/Run/ConnectAgents";
import { TaskView } from "./components/Run/RunView";
import { Sidebar } from "./components/Sidebar";
import { ThreadList } from "./components/Threads/ThreadList";
import { ThreadView } from "./components/Threads/ThreadView";
import { Icon } from "./components/ui/Icon";
import { Modal } from "./components/ui/Modal";
import { ToastProvider } from "./components/ui/Toast";
import { useBoardLive } from "./lib/useLive";

export type Route =
  | { name: "board" }
  | { name: "digest" }
  | { name: "task"; id: number }
  | { name: "brainstorms" }
  | { name: "brainstorm"; id: number }
  | { name: "threads" }
  | { name: "thread"; id: number }
  | { name: "knowledge" }
  | { name: "page"; id: number };

/** Where the app is: a view inside a scope (one workspace, or all of them when undefined). */
interface Location {
  workspace?: string;
  route: Route;
}

const parseRoute = (path: string): Route => {
  if (path.startsWith("digest")) return { name: "digest" };
  if (path.startsWith("brainstorms")) return { name: "brainstorms" };
  if (path.startsWith("threads")) return { name: "threads" };
  if (path.startsWith("knowledge")) return { name: "knowledge" };
  const page = path.match(/^page\/(\d+)/);
  if (page) return { name: "page", id: Number(page[1]) };
  const thread = path.match(/^thread\/(\d+)/);
  if (thread) return { name: "thread", id: Number(thread[1]) };
  const brainstorm = path.match(/^brainstorm\/(\d+)/);
  if (brainstorm) return { name: "brainstorm", id: Number(brainstorm[1]) };
  const match = path.match(/^task\/(\d+)/);
  return match ? { name: "task", id: Number(match[1]) } : { name: "board" };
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

const routePath = (route: Route): string =>
  route.name === "board" ? "" : "id" in route ? `${route.name}/${route.id}` : route.name;

const buildHash = ({ workspace, route }: Location) =>
  `#/${workspace ? `w/${encodeURIComponent(workspace)}/` : ""}${routePath(route)}`;

/** The list a detail view belongs to: where to land when its item may not be in the new scope. */
const listOf = (route: Route): Route => {
  switch (route.name) {
    case "task":
      return { name: "board" };
    case "thread":
      return { name: "threads" };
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
    if (!parsed.workspace && parsed.route.name === "board" && !window.location.hash.replace(/^#\/?/, "")) {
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

  const openTask = (id: number) => go({ name: "task", id });
  const openBoard = () => go({ name: "board" });
  const openWorkspaceBoard = (ws: string) => go({ name: "board" }, ws);
  const openDigest = () => go({ name: "digest" });
  const openBrainstorms = () => go({ name: "brainstorms" });
  const openBrainstorm = (id: number) => go({ name: "brainstorm", id });
  const openThreads = () => go({ name: "threads" });
  const openThread = (id: number) => go({ name: "thread", id });
  const openKnowledge = () => go({ name: "knowledge" });
  const openPage = (id: number) => go({ name: "page", id });

  const waiting = board.tasks.reduce((n, t) => n + t.waitingApproval, 0);
  useEffect(() => {
    if (route.name === "board") document.title = waiting ? `(${waiting}) Waiting · Lineo` : "Lineo";
  }, [waiting, route.name]);

  const main = board.error && !board.tasks.length ? (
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
      onBack={openBoard}
      onOpenWorkspace={openWorkspaceBoard}
      onDeleted={openBoard}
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
  ) : route.name === "knowledge" ? (
    <KnowledgeList workspace={workspace} now={now} onOpen={openPage} />
  ) : route.name === "thread" ? (
    <ThreadView
      key={route.id}
      threadId={route.id}
      boardTasks={board.tasks}
      agents={board.agents}
      now={now}
      onBack={openThreads}
      onOpenTask={openTask}
      onOpenBrainstorm={openBrainstorm}
    />
  ) : route.name === "threads" ? (
    <ThreadList workspace={workspace} now={now} onOpen={openThread} />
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
    <BrainstormList workspace={workspace} now={now} onOpen={openBrainstorm} onOpenTask={openTask} />
  ) : route.name === "digest" ? (
    <Digest
      workspace={workspace}
      now={now}
      onOpenTask={openTask}
      onOpenThread={openThread}
      onOpenPage={openPage}
      onOpenBrainstorm={openBrainstorm}
    />
  ) : (
    <Board
      live={board}
      now={now}
      workspace={workspace}
      onOpenTask={openTask}
      onOpenThread={openThread}
      onConnect={() => setConnectOpen(true)}
    />
  );

  return (
    <ToastProvider>
      <AppShell
        sidebar={
          <Sidebar
            tasks={board.tasks}
            agents={board.agents}
            workspaces={board.workspaces}
            workspace={workspace}
            onWorkspace={setWorkspace}
            onBoard={openBoard}
            onDigest={openDigest}
            onBrainstorms={openBrainstorms}
            onThreads={openThreads}
            onKnowledge={openKnowledge}
            route={route.name}
            onConnect={() => setConnectOpen(true)}
            now={now}
          />
        }
        main={main}
      />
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
