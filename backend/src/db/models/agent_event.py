"""Append-only log of what agents (and the human) did."""

from datetime import datetime

from sqlalchemy import JSON, Column, DateTime, ForeignKey, Integer, String, Text

from src.db.models.base import Base


class AgentEvent(Base):
    """Represent a single activity event.

    Attributes:
        id (int): Primary key, also used as SSE cursor.
        task_id (int | None): Task the event belongs to (None before an agent joins one).
        agent_id (int | None): Agent that produced it (None for the human).
        activity_id (int | None): Related activity, if any.
        brainstorm_id (int | None): Brainstorm a conversation event outside tasks belongs to.
        type (str): Event type, e.g. "tool_call", "task_status", "plan_edit".
        summary (str): Short human readable description.
        payload (dict): Raw details.
        ts (datetime): Timestamp.
        source_id (str | None): Transcript block it comes from, unique: the same block is stored once.
    """
    __tablename__ = "agent_events"

    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), index=True, nullable=True)
    agent_id = Column(Integer, ForeignKey("agents.id", ondelete="SET NULL"), index=True, nullable=True)
    activity_id = Column(Integer, ForeignKey("activities.id", ondelete="SET NULL"), nullable=True)
    brainstorm_id = Column(Integer, ForeignKey("brainstorms.id", ondelete="SET NULL"), index=True, nullable=True)
    type = Column(String(32), nullable=False)
    summary = Column(Text, nullable=False, default="")
    payload = Column(JSON, nullable=False, default=dict)
    ts = Column(DateTime, nullable=False, default=datetime.utcnow, index=True)
    source_id = Column(String(96), unique=True, index=True, nullable=True)
