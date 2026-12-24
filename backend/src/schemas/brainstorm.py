"""Schemas for brainstorms and their notes."""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

from src.schemas.agent import SessionOut


class BrainstormNoteCreate(BaseModel):
    kind: Literal["idea", "decision", "question", "reference"] = "idea"
    text: str = Field(..., min_length=1, max_length=4000)


class BrainstormNoteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    brainstorm_id: int
    kind: str
    text: str
    agent_id: Optional[int] = None
    created_at: datetime
    resolved: bool = False
    superseded: bool = False


class BrainstormNoteUpdate(BaseModel):
    text: Optional[str] = Field(None, min_length=1, max_length=4000)
    resolved: Optional[bool] = None
    superseded: Optional[bool] = None


class BrainstormUpdate(BaseModel):
    title: Optional[str] = Field(None, max_length=255)
    status: Optional[Literal["open", "archived"]] = None
    summary: Optional[str] = None


class BrainstormTask(BaseModel):
    id: int
    title: str
    status: str


class BrainstormOut(BaseModel):
    """A brainstorm with its notes, counts and the tasks that came out of it."""

    id: int
    title: Optional[str] = None
    workspace: Optional[str] = None
    session: Optional[str] = None
    status: str
    created_at: datetime
    updated_at: datetime
    messages: int = 0
    summary: Optional[str] = None
    distilled_at: Optional[datetime] = None
    undistilled: int = 0
    tokens: Optional[dict] = None  # the conversation's tokens, same fields as a task card
    notes: list[BrainstormNoteOut] = []
    tasks: list[BrainstormTask] = []
    sessions: list[SessionOut] = []
