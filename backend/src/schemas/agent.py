"""Pydantic schemas for agents, their activity events and messages."""

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


class AgentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    key: str
    name: str
    kind: str
    workspace: Optional[str] = None
    task_id: Optional[int] = None
    parent_agent_id: Optional[int] = None
    current_activity_id: Optional[int] = None
    status: str
    created_at: datetime
    last_seen: datetime
    last_seen_version: int
    todos: list[dict] = []
    todos_updated_at: Optional[datetime] = None


class AgentEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: Optional[int] = None
    agent_id: Optional[int] = None
    activity_id: Optional[int] = None
    type: str
    summary: str
    payload: dict
    ts: datetime


class MessageCreate(BaseModel):
    """A message from the human; `to_agent_id` None means broadcast."""

    body: str = Field(..., min_length=1)
    to_agent_id: Optional[int] = None
    activity_id: Optional[int] = None


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: int
    from_agent_id: Optional[int] = None
    to_agent_id: Optional[int] = None
    activity_id: Optional[int] = None
    sender: str
    body: str
    created_at: datetime


class SessionOut(BaseModel):
    """A client session that took part in a task or a brainstorm: `started_it` for the first one."""

    session: str
    client: Optional[str] = None
    first: datetime
    last: datetime
    messages: int = 0
    started_it: bool = False
