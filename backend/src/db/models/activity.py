"""Database model for activities: the ordered steps inside a task.

Ordering is given by `order_index`. Deleted activities are kept as
tombstones (`deleted_at_version`) so agents can be told which steps were
removed since the task version they last saw.
"""

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text

from src.db.models.base import Base

ACTIVITY_STATUSES = ("todo", "in_progress", "blocked", "done")


class Activity(Base):
    """Represent a step of a task.

    Attributes:
        id (int): Primary key.
        task_id (int): ID of the parent task.
        title (str): Task title.
        description (str | None): Optional description / instructions.
        status (str): One of `ACTIVITY_STATUSES`.
        order_index (int): Position within the task.
        assignee_agent_id (int | None): Agent currently owning the task.
        result (str | None): Outcome reported by the agent on completion.
        changed_by (str): "human" or "agent", author of the last change.
        changed_by_agent_id (int | None): Agent that made the last change.
        created_at_version (int): Task version in which the task was created.
        changed_at_version (int): Task version of the last change.
        deleted_at_version (int | None): Task version of deletion (tombstone).
        actual_start (datetime | None): When work started.
        actual_end (datetime | None): When work finished.
        checkpoint (bool): The human must approve before an agent starts the step.
        approval_status (str | None): None, "pending", "approved" or "rejected".
        approval_requested_by_agent_id (int | None): Agent waiting for the approval.
        approval_note (str | None): Note left by the human when rejecting.
    """
    __tablename__ = "activities"

    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), index=True, nullable=False)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    status = Column(String(32), nullable=False, default="todo")
    order_index = Column(Integer, nullable=False, default=0)
    assignee_agent_id = Column(Integer, ForeignKey("agents.id", ondelete="SET NULL"), nullable=True)
    result = Column(Text, nullable=True)
    changed_by = Column(String(16), nullable=False, default="human")
    changed_by_agent_id = Column(Integer, ForeignKey("agents.id", ondelete="SET NULL"), nullable=True)
    created_at_version = Column(Integer, nullable=False, default=0)
    changed_at_version = Column(Integer, nullable=False, default=0)
    deleted_at_version = Column(Integer, nullable=True)
    actual_start = Column(DateTime, nullable=True)
    actual_end = Column(DateTime, nullable=True)
    checkpoint = Column(Boolean, nullable=False, default=False)
    approval_status = Column(String(16), nullable=True)
    approval_requested_by_agent_id = Column(Integer, ForeignKey("agents.id", ondelete="SET NULL"), nullable=True)
    approval_requested_at = Column(DateTime, nullable=True)
    approval_note = Column(Text, nullable=True)
