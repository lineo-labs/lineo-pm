"""Labels on tasks, used to filter the board (e.g. branch, model, client)."""

from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint

from src.db.models.base import Base


class TaskLabel(Base):
    """A `key:value` label on a task. A task may have several values for one key.

    Attributes:
        id (int): Primary key.
        task_id (int): Labelled task.
        key (str): Label key, e.g. "branch".
        value (str): Label value, e.g. "feature/login".
        source (str): "auto" (from the agents' environment), "agent" or "human".
        created_at (datetime): When the label was added.
    """
    __tablename__ = "task_labels"
    __table_args__ = (
        UniqueConstraint("task_id", "key", "value", name="uq_task_labels"),
        Index("ix_task_labels_key_value", "key", "value"),
    )

    id = Column(Integer, primary_key=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), index=True, nullable=False)
    key = Column(String(64), nullable=False)
    value = Column(String(255), nullable=False)
    source = Column(String(16), nullable=False, default="auto")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
