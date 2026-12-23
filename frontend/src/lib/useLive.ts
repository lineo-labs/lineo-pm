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
  fetchWorkspaces,
  taskStreamUrl,
  toEvent,
} from "./api";
import type { Activity, Agent, AgentEvent, Message, Task, TaskCard, TaskTiming } from "./types";

const MAX_EVENTS = 500;

interface Stream {
  url: (afterId: number) => string;
  onState: () => void;
  onAgents: () => void;
  onEvent: (event: AgentEvent) => void;
}

/** Subscribe to an SSE stream, starting after `lastId`; returns the connection state. */
function useStream(enabled: boolean, lastId: React.MutableRefObject<number>, stream: Stream, deps: unknown[]) {
  const [connected, setConnected] = useState(false);
  const handlers = useRef(stream);
  handlers.current = stream;

  useEffect(() => {
    if (!enabled) return;
    const source = new EventSource(handlers.current.url(lastId.current));
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    source.addEventListener("state", () => handlers.current.onState());
    source.addEventListener("agents", () => handlers.current.onAgents());
    source.addEventListener("activity", (message) => {
      const event = toEvent(JSON.parse((message as MessageEvent).data));
      if (event.id <= lastId.current) return;
      lastId.current = event.id;
      handlers.current.onEvent(event);
    });
    return () => {
      source.close();
      setConnected(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);

  return connected;
}

export interface BoardLive {
  tasks: TaskCard[];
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
  const [agents, setAgents] = useState<Agent[]>([]);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [workspaces, setWorkspaces] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastId = useRef(0);

  const loadTasks = useCallback(async () => {
    const [t, w] = await Promise.all([fetchBoard(), fetchWorkspaces()]);
    setTasks(t);
    setWorkspaces(w);
  }, []);
  const loadAgents = useCallback(async () => setAgents(await fetchAllAgents()), []);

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

  return { tasks, agents, events, workspaces, loading, connected, error, refresh };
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

  const loadTask = useCallback(async () => {
    const [t, a, m] = await Promise.all([fetchTask(taskId), fetchActivities(taskId), fetchMessages(taskId)]);
    setTask(t);
    setActivities(a);
    setMessages(m);
  }, [taskId]);
  const loadAgents = useCallback(async () => setAgents(await fetchTaskAgents(taskId)), [taskId]);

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
