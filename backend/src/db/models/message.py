"""Messages exchanged between the human and the agents of a task."""

from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text

from src.db.models.base import Base


class Message(Base):
    """Represent a message on a task's board.

    A message with `to_agent_id` set to None is a broadcast to every agent of
    the task. `from_agent_id` None means the message comes from the human.

    Attributes:
        id (int): Primary key, also the read cursor.
        task_id (int): Task the message belongs to.
        from_agent_id (int | None): Sender agent, None for the human.
        to_agent_id (int | None): Recipient agent, None for broadcast.
        activity_id (int | None): Optional related activity.
        body (str): Message text.
        created_at (datetime): Timestamp.
    """
    __tablename__ = "messages"

    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), index=True, nullable=False)
    from_agent_id = Column(Integer, ForeignKey("agents.id", ondelete="SET NULL"), nullable=True)
    to_agent_id = Column(Integer, ForeignKey("agents.id", ondelete="SET NULL"), nullable=True)
    activity_id = Column(Integer, ForeignKey("activities.id", ondelete="SET NULL"), nullable=True)
    sender = Column(String(16), nullable=False, default="human")
    body = Column(Text, nullable=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
