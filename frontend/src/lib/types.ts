export type TaskStatus = "todo" | "in_progress" | "paused" | "done" | "cancelled";
export type ActivityStatus = "todo" | "in_progress" | "blocked" | "done";

export interface Task {
  id: number;
  title: string;
  description?: string;
  version: number;
  status: TaskStatus;
  workspace?: string;
  createdBy: "human" | "agent";
  createdByAgentId?: number;
  ownerAgentId?: number;
  createdAt: Date;
  updatedAt: Date;
  summary?: string;
  brainstormId?: number;
  threadId?: number;
  threadOrder: number;
  labels: Label[];
}

export interface Label {
  key: string;
  value: string;
  source: "auto" | "agent" | "human";
}

/** A task as listed on the board. */
export interface TaskCard extends Task {
  elapsedSeconds: number;
  workSeconds: number;
  agentSeconds: number;
  activitiesTotal: number;
  activitiesDone: number;
  currentActivity?: string;
  /** The first activity waiting on something. */
  blockedActivity?: { id: number; title: string };
  agentIds: number[];
  threadTitle?: string;
  tokens?: TokenCounts;
}

/** Tokens spent (fresh input, output, prompt cache) and Lineo's share of them (estimated). */
export interface TokenCounts {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  /** Context Lineo added: session start, notices, results of its tools. */
  lineoIn: number;
  /** What agents wrote to Lineo's tools. */
  lineoOut: number;
}

export interface TaskUsage {
  total: TokenCounts;
  outsideActivities?: TokenCounts;
  perActivity: Record<number, TokenCounts>;
  perAgent: (TokenCounts & { agentId?: number; name: string })[];
  perModel: (TokenCounts & { model: string })[];
  /** Lineo's share by tool or kind (session_start, notice). */
  lineo: Record<string, { in: number; out: number }>;
}

export interface Activity {
  id: number;
  taskId: number;
  title: string;
  description?: string;
  status: ActivityStatus;
  orderIndex: number;
  assigneeAgentId?: number;
  result?: string;
  changedBy: "human" | "agent";
  changedByAgentId?: number;
  changedAtVersion: number;
  actualStart?: Date;
  actualEnd?: Date;
}

export interface AgentTodo {
  content: string;
  status: "pending" | "in_progress" | "completed" | "cancelled";
  activeForm?: string;
}

export interface Agent {
  id: number;
  key: string;
  name: string;
  kind: string;
  workspace?: string;
  taskId?: number;
  parentAgentId?: number;
  currentActivityId?: number;
  status: "active" | "idle" | "done";
  createdAt: Date;
  lastSeen: Date;
  todos: AgentTodo[];
  todosUpdatedAt?: Date;
}

export interface AgentEvent {
  id: number;
  taskId?: number;
  agentId?: number;
  activityId?: number;
  type: string;
  summary: string;
  payload: Record<string, unknown>;
  ts: Date;
}

export interface Message {
  id: number;
  taskId: number;
  fromAgentId?: number;
  toAgentId?: number;
  activityId?: number;
  sender: "human" | "agent";
  body: string;
  createdAt: Date;
}

/** Time spent on a task: totals, per agent (subagents included) and per activity, in seconds. */
export interface TaskTiming {
  elapsed: number;
  work: number;
  agent: number;
  perAgent: Record<number, number>;
  perActivity: Record<number, number>;
}

export type NoteKind = "idea" | "decision" | "question" | "reference";

export interface BrainstormNote {
  id: number;
  brainstormId: number;
  kind: NoteKind;
  text: string;
  agentId?: number;
  createdAt: Date;
  /** A question that got its answer. */
  resolved: boolean;
  /** An idea overtaken by a later decision or idea. */
  superseded: boolean;
}

/** A conversation outside tasks (research, ideas, taking stock) and what came out of it. */
export interface Brainstorm {
  id: number;
  title?: string;
  workspace?: string;
  session?: string;
  status: "open" | "archived";
  createdAt: Date;
  updatedAt: Date;
  messages: number;
  /** Where the discussion is, written when it is distilled. */
  summary?: string;
  distilledAt?: Date;
  /** Requests and replies since the last distillation. */
  undistilled: number;
  /** Tokens the conversation cost, with Lineo's share. */
  tokens?: TokenCounts;
  notes: BrainstormNote[];
  tasks: { id: number; title: string; status: TaskStatus }[];
  /** Client sessions that took part: the first one started it, the others continued it. */
  sessions: WorkSession[];
}

/** A client session that worked on a task or took part in a brainstorm. */
export interface WorkSession {
  session: string;
  client?: string;
  first: Date;
  last: Date;
  messages: number;
  startedIt: boolean;
}

export type ThreadStatus = "active" | "paused" | "done" | "dropped";

/** A line of work toward a goal: its tasks are the stops on the line (done, in progress, planned). */
export interface Thread {
  id: number;
  title: string;
  goal?: string;
  status: ThreadStatus;
  workspace?: string;
  summary?: string;
  /** What is still missing, most important first. */
  missing?: string;
  summaryUpdatedAt?: Date;
  summaryByAgentId?: number;
  createdByAgentId?: number;
  createdAt: Date;
  updatedAt: Date;
  stops: { id: number; title: string; status: TaskStatus }[];
  brainstorms: number;
  openQuestions: number;
  /** Sum of the tokens of the thread's tasks. */
  tokens?: TokenCounts;
}

export interface ThreadNote {
  id: number;
  threadId: number;
  kind: "question" | "decision";
  text: string;
  resolved: boolean;
  agentId?: number;
  createdAt: Date;
}

export interface ThreadDetail extends Thread {
  tasks: TaskCard[];
  notes: ThreadNote[];
  fedBy: { id: number; title?: string; notes: number; tasks: number }[];
  fedNotes: { id: number; brainstormId: number; kind: "question" | "decision"; text: string }[];
}

export type PageItemKind = "decision" | "pitfall" | "code" | "question";

/** A knowledge page: what the project knows about one topic, written by agents as they finish tasks. */
export interface KnowledgePage {
  id: number;
  title: string;
  workspace?: string;
  what?: string;
  how?: string;
  /** No longer holds: kept, but not given to agents. */
  outdated: boolean;
  createdAt: Date;
  updatedAt: Date;
  updatedByAgentId?: number;
  updatedByTaskId?: number;
  items: number;
  tasks: number;
}

export interface PageItem {
  id: number;
  kind: PageItemKind;
  text: string;
  resolved: boolean;
  taskId?: number;
  brainstormId?: number;
  createdAt: Date;
}

export interface PageDetail extends KnowledgePage {
  itemList: PageItem[];
  revisions: { id: number; taskId?: number; agentId?: number; change: string; createdAt: Date }[];
  taskList: { id: number; title: string; status: TaskStatus }[];
}

/** What a workspace is, and the map its agents get at session start. */
export interface Project {
  workspace: string;
  about?: string;
  aboutLimit: number;
  updatedAt?: Date;
  /** Agent that wrote the description; undefined when it was the human. */
  updatedBy?: string;
  map: string;
  mapTokens: number;
  mapBudget: number;
}

/** A decision that still holds, wherever it was written. */
export interface Decision {
  text: string;
  source: "page" | "thread" | "brainstorm";
  sourceId: number;
  sourceTitle?: string;
  workspace?: string;
  taskId?: number;
  createdAt: Date;
}
