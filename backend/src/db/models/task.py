"""Database model for tasks: the cards of the agents' board.

A task is a piece of work ("what is being done"). Agents create tasks on
their own or pick up the ones a human wrote; inside a task there is an
ordered list of activities (see `activity.py`). Every change to a task or
its activities bumps `version`, so agents can be told what moved.
"""

from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text

from src.db.models.base import Base

TASK_STATUSES = ("todo", "in_progress", "paused", "done", "cancelled")


class Task(Base):
    """Represent a task on the board.

    Attributes:
        id (int): Primary key.
        title (str): What the work is about.
        description (str | None): Details / goal for the agents.
        version (int): Monotonic counter bumped on every change.
        status (str): One of `TASK_STATUSES`.
        workspace (str | None): Repository the work happens in.
        created_by (str): "human" or "agent".
        created_by_agent_id (int | None): Agent that created it.
        owner_agent_id (int | None): Master agent driving the task.
        created_at (datetime): Creation timestamp.
        updated_at (datetime): Last change timestamp.
        summary (str | None): Outcome reported when the task is finished.
        edited_at_version (int): Version of the last edit of title/description/status.
        brainstorm_id (int | None): Brainstorm the work came out of.
        thread_id (int | None): Thread (line of work) the task is a stop of.
        thread_order (int): Position on the thread's line.
    """
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    version = Column(Integer, nullable=False, default=0, server_default="0")
    status = Column(String(16), nullable=False, default="todo", server_default="todo")
    workspace = Column(String(255), nullable=True, index=True)
    created_by = Column(String(16), nullable=False, default="human", server_default="human")
    created_by_agent_id = Column(Integer, ForeignKey("agents.id", ondelete="SET NULL", use_alter=True), nullable=True)
    owner_agent_id = Column(Integer, ForeignKey("agents.id", ondelete="SET NULL", use_alter=True), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    summary = Column(Text, nullable=True)
    edited_at_version = Column(Integer, nullable=False, default=0, server_default="0")
    brainstorm_id = Column(Integer, ForeignKey("brainstorms.id", ondelete="SET NULL"), nullable=True)
    thread_id = Column(Integer, ForeignKey("threads.id", ondelete="SET NULL"), index=True, nullable=True)
    thread_order = Column(Integer, nullable=False, default=0, server_default="0")
