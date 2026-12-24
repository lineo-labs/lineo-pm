import type {
  Activity,
  ActivityStatus,
  Agent,
  AgentEvent,
  Brainstorm,
  Message,
  NoteKind,
  Task,
  TaskCard,
  TaskTiming,
  WorkSession,
} from "./types";

export const API_BASE = import.meta.env.VITE_API_BASE ?? "/api";

// The backend stores naive UTC timestamps.
const utc = (value?: string | null): Date | undefined =>
  value ? new Date(/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`) : undefined;
const opt = <T,>(value: T | null | undefined): T | undefined => value ?? undefined;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      detail = (await response.json()).detail ?? detail;
    } catch {
      /* not JSON */
    }
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

const post = <T,>(path: string, body?: unknown) =>
  request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

/* eslint-disable @typescript-eslint/no-explicit-any */
export const toTask = (d: any): Task => ({
  id: d.id,
  title: d.title,
  description: opt(d.description),
  version: d.version,
  status: d.status,
  workspace: opt(d.workspace),
  createdBy: d.created_by,
  createdByAgentId: opt(d.created_by_agent_id),
  ownerAgentId: opt(d.owner_agent_id),
  createdAt: utc(d.created_at)!,
  updatedAt: utc(d.updated_at)!,
  summary: opt(d.summary),
  brainstormId: opt(d.brainstorm_id),
  labels: d.labels ?? [],
});

const toCard = (d: any): TaskCard => ({
  ...toTask(d),
  activitiesTotal: d.activities_total,
  activitiesDone: d.activities_done,
  currentActivity: opt(d.current_activity),
  waitingApproval: d.waiting_approval,
  agentIds: d.agent_ids ?? [],
  elapsedSeconds: d.elapsed_seconds ?? 0,
  workSeconds: d.work_seconds ?? 0,
  agentSeconds: d.agent_seconds ?? 0,
});

export const toActivity = (d: any): Activity => ({
  id: d.id,
  taskId: d.task_id,
  title: d.title,
  description: opt(d.description),
  status: d.status,
  orderIndex: d.order_index,
  assigneeAgentId: opt(d.assignee_agent_id),
  result: opt(d.result),
  changedBy: d.changed_by,
  changedByAgentId: opt(d.changed_by_agent_id),
  changedAtVersion: d.changed_at_version,
  actualStart: utc(d.actual_start),
  actualEnd: utc(d.actual_end),
  checkpoint: Boolean(d.checkpoint),
  approvalStatus: opt(d.approval_status),
  approvalRequestedByAgentId: opt(d.approval_requested_by_agent_id),
  approvalRequestedAt: utc(d.approval_requested_at),
  approvalNote: opt(d.approval_note),
});

export const toAgent = (d: any): Agent => ({
  id: d.id,
  key: d.key,
  name: d.name,
  kind: d.kind,
  workspace: opt(d.workspace),
  taskId: opt(d.task_id),
  parentAgentId: opt(d.parent_agent_id),
  currentActivityId: opt(d.current_activity_id),
  status: d.status,
  createdAt: utc(d.created_at)!,
  lastSeen: utc(d.last_seen)!,
  todos: (d.todos ?? []).map((t: any) => ({ content: t.content, status: t.status, activeForm: opt(t.active_form) })),
  todosUpdatedAt: utc(d.todos_updated_at),
});

export const toEvent = (d: any): AgentEvent => ({
  id: d.id,
  taskId: opt(d.task_id),
  agentId: opt(d.agent_id),
  activityId: opt(d.activity_id),
  type: d.type,
  summary: d.summary,
  payload: d.payload ?? {},
  ts: utc(d.ts)!,
});

export const toMessage = (d: any): Message => ({
  id: d.id,
  taskId: d.task_id,
  fromAgentId: opt(d.from_agent_id),
  toAgentId: opt(d.to_agent_id),
  activityId: opt(d.activity_id),
  sender: d.sender,
  body: d.body,
  createdAt: utc(d.created_at)!,
});
/* eslint-enable @typescript-eslint/no-explicit-any */

// Board
export const fetchBoard = async (workspace?: string) =>
  (await request<unknown[]>(`/tasks${workspace ? `?workspace=${encodeURIComponent(workspace)}` : ""}`)).map(toCard);
export const fetchWorkspaces = () => request<string[]>("/workspaces");
export const fetchAllAgents = async () => (await request<unknown[]>("/agents")).map(toAgent);
export const fetchAllEvents = async () => (await request<unknown[]>("/events?limit=200")).map(toEvent);
export const boardStreamUrl = (afterId: number) => `${API_BASE}/stream?after_id=${afterId}`;

// Tasks
export interface ActivityDraft {
  title: string;
  description?: string;
  checkpoint?: boolean;
}
export const createTask = async (payload: { title: string; description?: string; workspace?: string; activities: ActivityDraft[] }) =>
  toTask(await post("/tasks", payload));
export const fetchTask = async (id: number) => toTask(await request(`/tasks/${id}`));
export const fetchTaskTiming = async (id: number): Promise<TaskTiming> => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = await request<any>(`/tasks/${id}/timing`);
  return {
    elapsed: d.elapsed_seconds,
    work: d.work_seconds,
    agent: d.agent_seconds,
    perAgent: d.per_agent,
    perActivity: d.per_activity,
  };
};
export const updateTask = async (
  id: number,
  changes: { title?: string; description?: string | null; workspace?: string | null; brainstorm_id?: number | null },
) =>
  toTask(await request(`/tasks/${id}`, { method: "PUT", body: JSON.stringify(changes) }));
export const deleteTask = (id: number) => request<void>(`/tasks/${id}`, { method: "DELETE" });
export type TaskAction = "pause" | "resume" | "cancel" | "reopen";
export const taskAction = async (id: number, action: TaskAction) => toTask(await post(`/tasks/${id}/${action}`));

// Activities
export const fetchActivities = async (taskId: number) =>
  (await request<unknown[]>(`/tasks/${taskId}/activities`)).map(toActivity);
export const createActivity = async (
  taskId: number,
  payload: { title: string; description?: string; afterActivityId?: number; checkpoint?: boolean },
) =>
  toActivity(
    await post(`/tasks/${taskId}/activities`, {
      title: payload.title,
      description: payload.description,
      after_activity_id: payload.afterActivityId,
      checkpoint: payload.checkpoint ?? false,
    }),
  );
export const updateActivity = async (
  taskId: number,
  activityId: number,
  changes: { title?: string; description?: string | null; status?: ActivityStatus; checkpoint?: boolean },
) => toActivity(await request(`/tasks/${taskId}/activities/${activityId}`, { method: "PUT", body: JSON.stringify(changes) }));
export const deleteActivity = (taskId: number, activityId: number) =>
  request<void>(`/tasks/${taskId}/activities/${activityId}`, { method: "DELETE" });
export const reorderActivities = async (taskId: number, orderedIds: number[]) =>
  (await post<unknown[]>(`/tasks/${taskId}/activities/reorder`, { ordered_ids: orderedIds })).map(toActivity);
export const approveActivity = async (taskId: number, activityId: number) =>
  toActivity(await post(`/tasks/${taskId}/activities/${activityId}/approve`));
export const rejectActivity = async (taskId: number, activityId: number, note?: string) =>
  toActivity(await post(`/tasks/${taskId}/activities/${activityId}/reject`, { note: note || null }));
export const exportActivitiesUrl = (taskId: number) => `${API_BASE}/tasks/${taskId}/activities/export`;

// Agents, activity feed, messages
export const fetchTaskAgents = async (taskId: number) =>
  (await request<unknown[]>(`/tasks/${taskId}/agents`)).map(toAgent);
export const fetchTaskSessions = async (taskId: number) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (await request<any[]>(`/tasks/${taskId}/sessions`)).map(toSession);
export const fetchTaskEvents = async (taskId: number, activityId?: number) =>
  (
    await request<unknown[]>(`/tasks/${taskId}/events?limit=${activityId ? 2000 : 400}${activityId ? `&activity_id=${activityId}` : ""}`)
  ).map(toEvent);
export const fetchMessages = async (taskId: number) =>
  (await request<unknown[]>(`/tasks/${taskId}/messages`)).map(toMessage);
export const sendMessage = async (taskId: number, body: string, toAgentId?: number, activityId?: number) =>
  toMessage(await post(`/tasks/${taskId}/messages`, { body, to_agent_id: toAgentId ?? null, activity_id: activityId ?? null }));
export const taskStreamUrl = (taskId: number, afterId: number) => `${API_BASE}/tasks/${taskId}/stream?after_id=${afterId}`;

// Duplicates and merging
export const fetchSimilarTasks = async (taskId: number) => (await request<unknown[]>(`/tasks/${taskId}/similar`)).map(toCard);
export const mergeTask = async (taskId: number, intoTaskId: number) =>
  toTask(await post(`/tasks/${taskId}/merge`, { into_task_id: intoTaskId }));

// Digest
export interface DigestTask {
  id: number;
  title: string;
  status: Task["status"];
  workspace?: string;
  createdBy: "human" | "agent";
  summary?: string;
  updatedAt: Date;
  agents: string[];
  activities: { title: string; status: ActivityStatus; result?: string }[];
  requests: string[];
  workSeconds: number;
  elapsedSeconds: number;
}
const digestQuery = (days: number, workspace?: string) =>
  `days=${days}${workspace ? `&workspace=${encodeURIComponent(workspace)}` : ""}`;
export const fetchDigest = async (days: number, workspace?: string): Promise<DigestTask[]> => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = await request<{ tasks: any[] }>(`/digest?${digestQuery(days, workspace)}`);
  return data.tasks.map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    workspace: opt(t.workspace),
    createdBy: t.created_by,
    summary: opt(t.summary),
    updatedAt: utc(t.updated_at)!,
    agents: t.agents,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    activities: t.activities.map((a: any) => ({ title: a.title, status: a.status, result: opt(a.result) })),
    requests: t.requests,
    workSeconds: t.work_seconds ?? 0,
    elapsedSeconds: t.elapsed_seconds ?? 0,
  }));
};
export const fetchDigestMarkdown = async (days: number, workspace?: string) => {
  const response = await fetch(`${API_BASE}/digest.md?${digestQuery(days, workspace)}`);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return response.text();
};

// Brainstorms
/* eslint-disable @typescript-eslint/no-explicit-any */
const toBrainstorm = (d: any): Brainstorm => ({
  id: d.id,
  title: opt(d.title),
  workspace: opt(d.workspace),
  session: opt(d.session),
  status: d.status,
  createdAt: utc(d.created_at)!,
  updatedAt: utc(d.updated_at)!,
  messages: d.messages ?? 0,
  notes: (d.notes ?? []).map((n: any) => ({
    id: n.id,
    brainstormId: n.brainstorm_id,
    kind: n.kind,
    text: n.text,
    agentId: opt(n.agent_id),
    createdAt: utc(n.created_at)!,
  })),
  tasks: d.tasks ?? [],
  sessions: (d.sessions ?? []).map(toSession),
});
const toSession = (s: any): WorkSession => ({
  session: s.session,
  client: opt(s.client),
  first: utc(s.first)!,
  last: utc(s.last)!,
  messages: s.messages ?? 0,
  startedIt: Boolean(s.started_it),
});
/* eslint-enable @typescript-eslint/no-explicit-any */

export const fetchBrainstorms = async (options: { workspace?: string; q?: string; includeUntitled?: boolean } = {}) => {
  const params = new URLSearchParams();
  if (options.workspace) params.set("workspace", options.workspace);
  if (options.q) params.set("q", options.q);
  if (options.includeUntitled) params.set("include_untitled", "true");
  const query = params.toString();
  return (await request<unknown[]>(`/brainstorms${query ? `?${query}` : ""}`)).map(toBrainstorm);
};
export const fetchBrainstorm = async (id: number) => toBrainstorm(await request(`/brainstorms/${id}`));
export const updateBrainstorm = async (id: number, changes: { title?: string | null; status?: Brainstorm["status"] }) =>
  toBrainstorm(await request(`/brainstorms/${id}`, { method: "PATCH", body: JSON.stringify(changes) }));
export const deleteBrainstorm = (id: number) => request<void>(`/brainstorms/${id}`, { method: "DELETE" });
export const addBrainstormNote = (id: number, kind: NoteKind, text: string) =>
  post(`/brainstorms/${id}/notes`, { kind, text });
export const fetchBrainstormConversation = async (id: number, thinking = false) =>
  (await request<unknown[]>(`/brainstorms/${id}/conversation${thinking ? "?thinking=true" : ""}`)).map(toEvent);

