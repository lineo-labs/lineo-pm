import { useCallback, useEffect, useState } from "react";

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

type Route =
  | { name: "board" }
  | { name: "digest" }
  | { name: "task"; id: number }
  | { name: "brainstorms" }
  | { name: "brainstorm"; id: number }
  | { name: "threads" }
  | { name: "thread"; id: number }
  | { name: "knowledge" }
  | { name: "page"; id: number };

const parseHash = (): Route => {
  const hash = window.location.hash;
  if (hash.startsWith("#/digest")) return { name: "digest" };
  if (hash.startsWith("#/brainstorms")) return { name: "brainstorms" };
  if (hash.startsWith("#/threads")) return { name: "threads" };
  if (hash.startsWith("#/knowledge")) return { name: "knowledge" };
  const page = hash.match(/^#\/page\/(\d+)/);
  if (page) return { name: "page", id: Number(page[1]) };
  const thread = hash.match(/^#\/thread\/(\d+)/);
  if (thread) return { name: "thread", id: Number(thread[1]) };
  const brainstorm = hash.match(/^#\/brainstorm\/(\d+)/);
  if (brainstorm) return { name: "brainstorm", id: Number(brainstorm[1]) };
  const match = hash.match(/^#\/task\/(\d+)/);
  return match ? { name: "task", id: Number(match[1]) } : { name: "board" };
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
  const [route, setRoute] = useState<Route>(parseHash);
  const [connectOpen, setConnectOpen] = useState(false);
  const [workspace, setWorkspaceState] = useState<string | undefined>(() => {
    try {
      return window.localStorage.getItem(WS_KEY) || undefined;
    } catch {
      return undefined;
    }
  });

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const setWorkspace = useCallback((ws?: string) => {
    setWorkspaceState(ws);
    try {
      if (ws) window.localStorage.setItem(WS_KEY, ws);
      else window.localStorage.removeItem(WS_KEY);
    } catch {
      /* storage unavailable */
    }
  }, []);

  const openTask = (id: number) => {
    window.location.hash = `#/task/${id}`;
  };
  const openBoard = () => {
    if (window.location.hash) window.location.hash = "#/";
  };
  const openDigest = () => {
    window.location.hash = "#/digest";
  };
  const openBrainstorms = () => {
    window.location.hash = "#/brainstorms";
  };
  const openBrainstorm = (id: number) => {
    window.location.hash = `#/brainstorm/${id}`;
  };
  const openThreads = () => {
    window.location.hash = "#/threads";
  };
  const openThread = (id: number) => {
    window.location.hash = `#/thread/${id}`;
  };
  const openKnowledge = () => {
    window.location.hash = "#/knowledge";
  };
  const openPage = (id: number) => {
    window.location.hash = `#/page/${id}`;
  };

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
