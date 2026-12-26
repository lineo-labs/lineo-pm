"""Schemas for threads (lines of work), their notes and tasks."""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

from src.schemas.task import TaskCard

ThreadStatus = Literal["active", "paused", "done", "dropped"]


class ThreadCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    goal: Optional[str] = None
    workspace: Optional[str] = None
    task_ids: list[int] = []
    brainstorm_id: Optional[int] = None


class ThreadUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    goal: Optional[str] = None
    status: Optional[ThreadStatus] = None
    summary: Optional[str] = None
    missing: Optional[str] = None


class ThreadNoteCreate(BaseModel):
    kind: Literal["question", "decision"] = "question"
    text: str = Field(..., min_length=1, max_length=4000)


class ThreadNoteUpdate(BaseModel):
    text: Optional[str] = Field(None, min_length=1, max_length=4000)
    resolved: Optional[bool] = None


class ThreadNoteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    thread_id: int
    kind: str
    text: str
    resolved: bool
    agent_id: Optional[int] = None
    created_at: datetime


class ThreadTaskAdd(BaseModel):
    """An existing task (`task_id`) or a new planned one (`title`)."""

    task_id: Optional[int] = None
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None


class ThreadReorder(BaseModel):
    ordered_task_ids: list[int]


class ThreadStop(BaseModel):
    id: int
    title: str
    status: str


class ThreadBrainstormOut(BaseModel):
    id: int
    title: Optional[str] = None
    notes: int = 0
    tasks: int = 0


class FedNote(BaseModel):
    """An open question or decision of a brainstorm that feeds the thread."""

    id: int
    brainstorm_id: int
    kind: str
    text: str


class ThreadOut(BaseModel):
    """A thread with its line of stops (light: for lists)."""

    id: int
    title: str
    goal: Optional[str] = None
    status: str
    workspace: Optional[str] = None
    summary: Optional[str] = None
    missing: Optional[str] = None
    summary_updated_at: Optional[datetime] = None
    summary_by_agent_id: Optional[int] = None
    created_by_agent_id: Optional[int] = None
    created_at: datetime
    updated_at: datetime
    stops: list[ThreadStop] = []
    brainstorms: int = 0
    open_questions: int = 0
    tokens: Optional[dict] = None  # sum of the thread's tasks, same fields as a task card


class ThreadDetail(ThreadOut):
    """A thread with its tasks as board cards, notes and the brainstorms that feed it."""

    tasks: list[TaskCard] = []
    notes: list[ThreadNoteOut] = []
    fed_by: list[ThreadBrainstormOut] = []
    fed_notes: list[FedNote] = []


class FromBrainstorm(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    goal: Optional[str] = None
    idea_ids: list[int] = []
