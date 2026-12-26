import { useCallback, useEffect, useRef, useState } from "react";

import {
  boardStreamUrl,
  fetchActivities,
  fetchAllAgents,
  fetchAllEvents,
  fetchBoard,
  fetchMessages,
  fetchTask,
  fetchTaskAgents,
  fetchTaskEvents,
  fetchTaskTiming,
  fetchThreads,
  fetchWorkspaces,
  taskStreamUrl,
  toEvent,
} from "./api";
import type { Activity, Agent, AgentEvent, Message, Task, TaskCard, TaskTiming, Thread } from "./types";

const MAX_EVENTS = 500;
// the server pings every few seconds: silence this long means the connection is stuck (proxy, sleep, …)
const STALE_STREAM_MS = 15000;
// safety net: reload the state this often even when the stream says nothing changed
const RESYNC_MS = 15000;

/** Wraps a loader so that only the latest call applies its result (an older, slower response is dropped). */
function useLatest<T>(load: () => Promise<T>, apply: (value: T) => void) {
  const seq = useRef(0);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  return useCallback(async () => {
    const mine = ++seq.current;
    const value = await load();
    if (mine === seq.current) applyRef.current(value);
  }, [load]);
}

interface Stream {
  url: (afterId: number) => string;
  onState: () => void;
  onAgents: () => void;
  onEvent: (event: AgentEvent) => void;
}

/** Subscribe to an SSE stream, starting after `lastId`; returns the connection state.

The stream is reopened when it goes silent, and the state is reloaded periodically and when the
page becomes visible again, so a stuck connection never leaves stale data on screen.
*/
function useStream(enabled: boolean, lastId: React.MutableRefObject<number>, stream: Stream, deps: unknown[]) {
  const [connected, setConnected] = useState(false);
  const [generation, setGeneration] = useState(0);
  const handlers = useRef(stream);
  handlers.current = stream;

  useEffect(() => {
    if (!enabled) return;
    let lastMessage = Date.now();
    const alive = () => {
      lastMessage = Date.now();
    };
    const source = new EventSource(handlers.current.url(lastId.current));
    source.onopen = () => {
      alive();
      setConnected(true);
    };
    source.onerror = () => setConnected(false);
    source.addEventListener("ping", alive);
    source.addEventListener("state", () => {
      alive();
      handlers.current.onState();
    });
    source.addEventListener("agents", () => {
      alive();
      handlers.current.onAgents();
    });
    source.addEventListener("activity", (message) => {
      alive();
      const event = toEvent(JSON.parse((message as MessageEvent).data));
      if (event.id <= lastId.current) return;
      lastId.current = event.id;
      handlers.current.onEvent(event);
    });
    const resync = () => {
      handlers.current.onState();
      handlers.current.onAgents();
    };
    const watchdog = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastMessage > STALE_STREAM_MS) setGeneration((g) => g + 1);
      else resync();
    }, RESYNC_MS);
    const onVisible = () => document.visibilityState === "visible" && resync();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(watchdog);
      document.removeEventListener("visibilitychange", onVisible);
      source.close();
      setConnected(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, generation, ...deps]);

  return connected;
}

export interface BoardLive {
  tasks: TaskCard[];
  threads: Thread[];
  agents: Agent[];
  events: AgentEvent[]; // newest first
  workspaces: string[];
  loading: boolean;
  connected: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

/** The whole board, kept live. */
export function useBoardLive(): BoardLive {
  const [tasks, setTasks] = useState<TaskCard[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [workspaces, setWorkspaces] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastId = useRef(0);

  const fetchTasks = useCallback(() => Promise.all([fetchBoard(), fetchThreads(), fetchWorkspaces()]), []);
  const loadTasks = useLatest(fetchTasks, ([t, th, w]) => {
    setTasks(t);
    setThreads(th);
    setWorkspaces(w);
  });
  const loadAgents = useLatest(fetchAllAgents, setAgents);

  const refresh = useCallback(async () => {
    try {
      await Promise.all([loadTasks(), loadAgents()]);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "API error");
    } finally {
      setLoading(false);
    }
  }, [loadTasks, loadAgents]);

  useEffect(() => {
    (async () => {
      try {
        const initial = await fetchAllEvents();
        setEvents(initial);
        lastId.current = initial[0]?.id ?? 0;
      } catch {
        /* refresh reports the error */
      }
      await refresh();
      setReady(true);
    })();
  }, [refresh]);

  const connected = useStream(
    ready,
    lastId,
    {
      url: boardStreamUrl,
      onState: () => loadTasks().catch(() => undefined),
      onAgents: () => loadAgents().catch(() => undefined),
      onEvent: (event) => setEvents((current) => [event, ...current].slice(0, MAX_EVENTS)),
    },
    [],
  );

  return { tasks, threads, agents, events, workspaces, loading, connected, error, refresh };
}

export interface TaskLive {
  task: Task | null;
  activities: Activity[];
  agents: Agent[];
  events: AgentEvent[]; // newest first
  messages: Message[];
  timing: TaskTiming | null;
  connected: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  setActivities: (activities: Activity[]) => void;
}

/** One task with its activities, agents, feed and messages, kept live. */
export function useTaskLive(taskId: number): TaskLive {
  const [task, setTask] = useState<Task | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [timing, setTiming] = useState<TaskTiming | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastId = useRef(0);

  // working time moves with every agent event: refresh it periodically rather than on each one
  useEffect(() => {
    let active = true;
    const load = () => fetchTaskTiming(taskId).then((t) => active && setTiming(t)).catch(() => undefined);
    load();
    const id = window.setInterval(load, 20000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [taskId]);

  const fetchAll = useCallback(
    () => Promise.all([fetchTask(taskId), fetchActivities(taskId), fetchMessages(taskId)]),
    [taskId],
  );
  const loadTask = useLatest(fetchAll, ([t, a, m]) => {
    setTask(t);
    setActivities(a);
    setMessages(m);
  });
  const fetchAgents = useCallback(() => fetchTaskAgents(taskId), [taskId]);
  const loadAgents = useLatest(fetchAgents, setAgents);

  const refresh = useCallback(async () => {
    try {
      await Promise.all([loadTask(), loadAgents()]);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "API error");
    }
  }, [loadTask, loadAgents]);

  useEffect(() => {
    setReady(false);
    setTask(null);
    lastId.current = 0;
    (async () => {
      try {
        const initial = await fetchTaskEvents(taskId);
        setEvents(initial);
        lastId.current = initial[0]?.id ?? 0;
      } catch {
        /* refresh reports the error */
      }
      await refresh();
      setReady(true);
    })();
  }, [taskId, refresh]);

  const connected = useStream(
    ready,
    lastId,
    {
      url: (afterId) => taskStreamUrl(taskId, afterId),
      onState: () => loadTask().catch(() => undefined),
      onAgents: () => loadAgents().catch(() => undefined),
      onEvent: (event) => {
        setEvents((current) => [event, ...current].slice(0, MAX_EVENTS));
        if (event.type === "message") loadTask().catch(() => undefined);
      },
    },
    [taskId],
  );

  return { task, activities, agents, events, messages, timing, connected, error, refresh, setActivities };
}
