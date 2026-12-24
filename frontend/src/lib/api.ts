import type {
  Activity,
  ActivityStatus,
  Agent,
  AgentEvent,
  Brainstorm,
  KnowledgePage,
  Message,
  PageDetail,
  NoteKind,
  Task,
  TaskCard,
  TaskTiming,
  TaskUsage,
  Thread,
  ThreadDetail,
  ThreadNote,
  ThreadStatus,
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
  threadId: opt(d.thread_id),
  threadOrder: d.thread_order ?? 0,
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
  threadTitle: opt(d.thread_title),
  tokens: d.tokens ? toTokens(d.tokens) : undefined,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const toTokens = (t: any) => ({
  input: t?.input ?? 0,
  output: t?.output ?? 0,
  cacheRead: t?.cache_read ?? 0,
  cacheWrite: t?.cache_write ?? 0,
  reasoning: t?.reasoning ?? 0,
  lineoIn: t?.lineo_in ?? 0,
  lineoOut: t?.lineo_out ?? 0,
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
  changes: {
    title?: string;
    description?: string | null;
    workspace?: string | null;
    brainstorm_id?: number | null;
    thread_id?: number | null;
  },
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

// Digest: what changed in a period
export interface DigestTask {
  id: number;
  title: string;
  status: Task["status"];
  workspace?: string;
  summary?: string;
  updatedAt: Date;
  threadId?: number;
  agents: string[];
  activitiesDone: number;
  activitiesTotal: number;
  request?: string;
  workSeconds: number;
  tokens: number;
}
export interface DigestNote {
  text: string;
  source: "brainstorm" | "thread" | "page";
  sourceId: number;
  sourceTitle?: string;
}
export interface DigestThread {
  id: number;
  title: string;
  status: ThreadStatus;
  goal?: string;
  summary?: string;
  stops: { id: number; title: string; status: Task["status"] }[];
  tasks: DigestTask[];
  decisions: DigestNote[];
  questions: DigestNote[];
}
export interface Digest {
  days: number;
  totals: {
    tasksFinished: number;
    tasksMoving: number;
    decisions: number;
    pages: number;
    openQuestions: number;
    workSeconds: number;
    tokens: number;
    lineoShare: number;
  };
  threads: DigestThread[];
  otherTasks: DigestTask[];
  decisions: DigestNote[];
  pages: { id: number; title: string; what?: string; created: boolean; tasks: number[] }[];
  discussions: { id: number; title?: string; summary?: string; newNotes: number }[];
  openQuestions: DigestNote[];
}
const digestQuery = (days: number, workspace?: string) =>
  `days=${days}${workspace ? `&workspace=${encodeURIComponent(workspace)}` : ""}`;
/* eslint-disable @typescript-eslint/no-explicit-any */
const toDigestTask = (t: any): DigestTask => ({
  id: t.id,
  title: t.title,
  status: t.status,
  workspace: opt(t.workspace),
  summary: opt(t.summary),
  updatedAt: utc(t.updated_at)!,
  threadId: opt(t.thread_id),
  agents: t.agents ?? [],
  activitiesDone: t.activities_done ?? 0,
  activitiesTotal: t.activities_total ?? 0,
  request: opt(t.request),
  workSeconds: t.work_seconds ?? 0,
  tokens: t.tokens ?? 0,
});
const toDigestNote = (n: any): DigestNote => ({ text: n.text, source: n.source, sourceId: n.source_id, sourceTitle: opt(n.source_title) });
export const fetchDigest = async (days: number, workspace?: string): Promise<Digest> => {
  const d = await request<any>(`/digest?${digestQuery(days, workspace)}`);
  return {
    days: d.days,
    totals: {
      tasksFinished: d.totals.tasks_finished,
      tasksMoving: d.totals.tasks_moving,
      decisions: d.totals.decisions,
      pages: d.totals.pages,
      openQuestions: d.totals.open_questions,
      workSeconds: d.totals.work_seconds,
      tokens: d.totals.tokens,
      lineoShare: d.totals.lineo_share,
    },
    threads: d.threads.map((t: any) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      goal: opt(t.goal),
      summary: opt(t.summary),
      stops: t.stops,
      tasks: t.tasks.map(toDigestTask),
      decisions: t.decisions.map(toDigestNote),
      questions: t.questions.map(toDigestNote),
    })),
    otherTasks: d.other_tasks.map(toDigestTask),
    decisions: d.decisions.map(toDigestNote),
    pages: d.pages.map((p: any) => ({ id: p.id, title: p.title, what: opt(p.what), created: Boolean(p.created), tasks: p.tasks ?? [] })),
    discussions: d.discussions.map((b: any) => ({ id: b.id, title: opt(b.title), summary: opt(b.summary), newNotes: b.new_notes ?? 0 })),
    openQuestions: d.open_questions.map(toDigestNote),
  };
};
/* eslint-enable @typescript-eslint/no-explicit-any */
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
  summary: opt(d.summary),
  distilledAt: utc(d.distilled_at),
  undistilled: d.undistilled ?? 0,
  tokens: d.tokens ? toTokens(d.tokens) : undefined,
  notes: (d.notes ?? []).map((n: any) => ({
    id: n.id,
    brainstormId: n.brainstorm_id,
    kind: n.kind,
    text: n.text,
    agentId: opt(n.agent_id),
    createdAt: utc(n.created_at)!,
    resolved: Boolean(n.resolved),
    superseded: Boolean(n.superseded),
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
export const updateBrainstorm = async (
  id: number,
  changes: { title?: string | null; status?: Brainstorm["status"]; summary?: string | null },
) =>
  toBrainstorm(await request(`/brainstorms/${id}`, { method: "PATCH", body: JSON.stringify(changes) }));
export const deleteBrainstorm = (id: number) => request<void>(`/brainstorms/${id}`, { method: "DELETE" });
/** Delete the brainstorms nothing came out of (untitled, no notes, no task, feeding no thread, idle). */
export const cleanupBrainstorms = async (workspace?: string) =>
  (await post<{ deleted: number[] }>(`/brainstorms/cleanup${workspace ? `?workspace=${encodeURIComponent(workspace)}` : ""}`)).deleted;
export const addBrainstormNote = (id: number, kind: NoteKind, text: string) =>
  post(`/brainstorms/${id}/notes`, { kind, text });
export const updateBrainstormNote = (id: number, noteId: number, changes: { text?: string; resolved?: boolean; superseded?: boolean }) =>
  request(`/brainstorms/${id}/notes/${noteId}`, { method: "PATCH", body: JSON.stringify(changes) });
export const deleteBrainstormNote = (id: number, noteId: number) =>
  request<void>(`/brainstorms/${id}/notes/${noteId}`, { method: "DELETE" });
export const fetchBrainstormConversation = async (id: number, thinking = false) =>
  (await request<unknown[]>(`/brainstorms/${id}/conversation${thinking ? "?thinking=true" : ""}`)).map(toEvent);

// Threads
/* eslint-disable @typescript-eslint/no-explicit-any */
const toThread = (d: any): Thread => ({
  id: d.id,
  title: d.title,
  goal: opt(d.goal),
  status: d.status,
  workspace: opt(d.workspace),
  summary: opt(d.summary),
  summaryUpdatedAt: utc(d.summary_updated_at),
  summaryByAgentId: opt(d.summary_by_agent_id),
  createdByAgentId: opt(d.created_by_agent_id),
  createdAt: utc(d.created_at)!,
  updatedAt: utc(d.updated_at)!,
  stops: d.stops ?? [],
  brainstorms: d.brainstorms ?? 0,
  openQuestions: d.open_questions ?? 0,
  tokens: d.tokens ? toTokens(d.tokens) : undefined,
});
const toThreadNote = (n: any): ThreadNote => ({
  id: n.id,
  threadId: n.thread_id,
  kind: n.kind,
  text: n.text,
  resolved: Boolean(n.resolved),
  agentId: opt(n.agent_id),
  createdAt: utc(n.created_at)!,
});
const toThreadDetail = (d: any): ThreadDetail => ({
  ...toThread(d),
  tasks: (d.tasks ?? []).map(toCard),
  notes: (d.notes ?? []).map(toThreadNote),
  fedBy: (d.fed_by ?? []).map((b: any) => ({ id: b.id, title: opt(b.title), notes: b.notes ?? 0, tasks: b.tasks ?? 0 })),
  fedNotes: (d.fed_notes ?? []).map((n: any) => ({ id: n.id, brainstormId: n.brainstorm_id, kind: n.kind, text: n.text })),
});
/* eslint-enable @typescript-eslint/no-explicit-any */

export const fetchThreads = async (options: { workspace?: string; status?: string; q?: string } = {}) => {
  const params = new URLSearchParams();
  if (options.workspace) params.set("workspace", options.workspace);
  if (options.status) params.set("status", options.status);
  if (options.q) params.set("q", options.q);
  const query = params.toString();
  return (await request<unknown[]>(`/threads${query ? `?${query}` : ""}`)).map(toThread);
};
export const fetchThread = async (id: number) => toThreadDetail(await request(`/threads/${id}`));
export const createThread = async (payload: { title: string; goal?: string; workspace?: string; task_ids?: number[] }) =>
  toThreadDetail(await post("/threads", payload));
export const updateThread = async (
  id: number,
  changes: { title?: string; goal?: string | null; status?: ThreadStatus; summary?: string | null },
) => toThreadDetail(await request(`/threads/${id}`, { method: "PATCH", body: JSON.stringify(changes) }));
export const deleteThread = (id: number) => request<void>(`/threads/${id}`, { method: "DELETE" });
export const addThreadTask = async (id: number, taskId: number) =>
  toThreadDetail(await post(`/threads/${id}/tasks`, { task_id: taskId }));
export const planThreadTask = async (id: number, title: string) =>
  toThreadDetail(await post(`/threads/${id}/tasks`, { title }));
export const removeThreadTask = async (id: number, taskId: number) =>
  toThreadDetail(await request(`/threads/${id}/tasks/${taskId}`, { method: "DELETE" }));
export const reorderThread = async (id: number, orderedTaskIds: number[]) =>
  toThreadDetail(await post(`/threads/${id}/reorder`, { ordered_task_ids: orderedTaskIds }));
export const linkThreadBrainstorm = async (id: number, brainstormId: number) =>
  toThreadDetail(await post(`/threads/${id}/brainstorms/${brainstormId}`));
export const unlinkThreadBrainstorm = async (id: number, brainstormId: number) =>
  toThreadDetail(await request(`/threads/${id}/brainstorms/${brainstormId}`, { method: "DELETE" }));
export const addThreadNote = async (id: number, kind: ThreadNote["kind"], text: string) =>
  toThreadNote(await post(`/threads/${id}/notes`, { kind, text }));
export const updateThreadNote = async (id: number, noteId: number, changes: { text?: string; resolved?: boolean }) =>
  toThreadNote(await request(`/threads/${id}/notes/${noteId}`, { method: "PATCH", body: JSON.stringify(changes) }));
export const deleteThreadNote = (id: number, noteId: number) =>
  request<void>(`/threads/${id}/notes/${noteId}`, { method: "DELETE" });
export const threadFromBrainstorm = async (brainstormId: number, payload: { title?: string; goal?: string; idea_ids: number[] }) =>
  toThreadDetail(await post(`/brainstorms/${brainstormId}/thread`, payload));
export const fetchBrainstormThreads = async (brainstormId: number) =>
  (await request<unknown[]>(`/brainstorms/${brainstormId}/threads`)).map(toThread);

// Knowledge pages
/* eslint-disable @typescript-eslint/no-explicit-any */
const toPage = (d: any): KnowledgePage => ({
  id: d.id,
  title: d.title,
  workspace: opt(d.workspace),
  what: opt(d.what),
  how: opt(d.how),
  createdAt: utc(d.created_at)!,
  updatedAt: utc(d.updated_at)!,
  updatedByAgentId: opt(d.updated_by_agent_id),
  updatedByTaskId: opt(d.updated_by_task_id),
  items: d.items ?? 0,
  tasks: d.tasks ?? 0,
});
const toPageDetail = (d: any): PageDetail => ({
  ...toPage(d),
  itemList: (d.item_list ?? []).map((i: any) => ({
    id: i.id,
    kind: i.kind,
    text: i.text,
    resolved: Boolean(i.resolved),
    taskId: opt(i.task_id),
    brainstormId: opt(i.brainstorm_id),
    createdAt: utc(i.created_at)!,
  })),
  revisions: (d.revisions ?? []).map((r: any) => ({
    id: r.id,
    taskId: opt(r.task_id),
    agentId: opt(r.agent_id),
    change: r.change,
    createdAt: utc(r.created_at)!,
  })),
  taskList: d.task_list ?? [],
});
/* eslint-enable @typescript-eslint/no-explicit-any */

export const fetchPages = async (options: { workspace?: string; q?: string } = {}) => {
  const params = new URLSearchParams();
  if (options.workspace) params.set("workspace", options.workspace);
  if (options.q) params.set("q", options.q);
  const query = params.toString();
  return (await request<unknown[]>(`/knowledge${query ? `?${query}` : ""}`)).map(toPage);
};
export const fetchPage = async (id: number) => toPageDetail(await request(`/knowledge/${id}`));
export const deletePage = (id: number) => request<void>(`/knowledge/${id}`, { method: "DELETE" });
export const fetchTaskPages = async (taskId: number) => (await request<unknown[]>(`/tasks/${taskId}/pages`)).map(toPage);
export const pageMarkdownUrl = (id: number) => `${API_BASE}/knowledge/${id}/markdown`;
export const exportPagesUrl = (workspace?: string) =>
  `${API_BASE}/knowledge/export.md${workspace ? `?workspace=${encodeURIComponent(workspace)}` : ""}`;

// Tokens
export const fetchTaskUsage = async (taskId: number): Promise<TaskUsage> => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = await request<any>(`/tasks/${taskId}/usage`);
  return {
    total: toTokens(d.total),
    outsideActivities: d.outside_activities ? toTokens(d.outside_activities) : undefined,
    perActivity: Object.fromEntries(Object.entries(d.per_activity ?? {}).map(([k, v]) => [Number(k), toTokens(v)])),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    perAgent: (d.per_agent ?? []).map((a: any) => ({ ...toTokens(a), agentId: opt(a.agent_id), name: a.name })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    perModel: (d.per_model ?? []).map((m: any) => ({ ...toTokens(m), model: m.model })),
    lineo: d.lineo ?? {},
  };
};

