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
  waitingApproval: number;
  agentIds: number[];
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
  checkpoint: boolean;
  approvalStatus?: "pending" | "approved" | "rejected";
  approvalRequestedByAgentId?: number;
  approvalRequestedAt?: Date;
  approvalNote?: string;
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
