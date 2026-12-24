"""Pydantic schemas for tasks (the board) and their activities."""

from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field

ACTIVITY_STATUS_PATTERN = "^(todo|in_progress|blocked|done)$"


class ActivityDraft(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None
    checkpoint: bool = False


class TaskCreate(BaseModel):
    """A task written by the human; agents can pick it up from the board."""

    title: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None
    workspace: Optional[str] = None
    activities: List[ActivityDraft] = Field(default_factory=list)


class TaskUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None
    workspace: Optional[str] = None
    brainstorm_id: Optional[int] = None  # null unlinks the task from the brainstorm it came out of
    thread_id: Optional[int] = None  # null takes the task off its thread


class TaskMerge(BaseModel):
    into_task_id: int


class TaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: Optional[str] = None
    version: int
    status: str
    workspace: Optional[str] = None
    created_by: str
    created_by_agent_id: Optional[int] = None
    owner_agent_id: Optional[int] = None
    created_at: datetime
    updated_at: datetime
    summary: Optional[str] = None
    brainstorm_id: Optional[int] = None
    thread_id: Optional[int] = None
    thread_order: int = 0


class LabelOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    key: str
    value: str
    source: str


class LabelValue(BaseModel):
    value: str
    count: int


class TaskCard(TaskOut):
    """A task as shown on the board, with a digest of its activities and agents."""

    activities_total: int = 0
    activities_done: int = 0
    current_activity: Optional[str] = None
    waiting_approval: int = 0
    agent_ids: List[int] = Field(default_factory=list)
    labels: List[LabelOut] = Field(default_factory=list)
    elapsed_seconds: int = 0
    work_seconds: int = 0
    agent_seconds: int = 0
    thread_title: Optional[str] = None
    tokens: Optional[dict] = None  # input, output, cache_read, cache_write, reasoning, lineo_in, lineo_out


class TaskTiming(BaseModel):
    """Time spent on a task: totals, per agent (subagents included) and per activity."""

    elapsed_seconds: int
    work_seconds: int
    agent_seconds: int
    per_agent: dict[int, int]
    per_activity: dict[int, int]


class ActivityCreate(BaseModel):
    """Appended at the end unless `after_activity_id` is set."""

    title: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None
    after_activity_id: Optional[int] = None
    checkpoint: bool = False


class ActivityUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None
    status: Optional[str] = Field(None, pattern=ACTIVITY_STATUS_PATTERN)
    result: Optional[str] = None
    assignee_agent_id: Optional[int] = None
    checkpoint: Optional[bool] = None


class ActivityReject(BaseModel):
    note: Optional[str] = None


class ActivityOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: int
    title: str
    description: Optional[str] = None
    status: str
    order_index: int
    assignee_agent_id: Optional[int] = None
    result: Optional[str] = None
    changed_by: str
    changed_by_agent_id: Optional[int] = None
    changed_at_version: int
    actual_start: Optional[datetime] = None
    actual_end: Optional[datetime] = None
    checkpoint: bool = False
    approval_status: Optional[str] = None
    approval_requested_by_agent_id: Optional[int] = None
    approval_requested_at: Optional[datetime] = None
    approval_note: Optional[str] = None


class ActivityReorder(BaseModel):
    ordered_ids: List[int] = Field(..., min_length=1)
