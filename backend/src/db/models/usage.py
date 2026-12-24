"""Token usage: what agents spent per reply, and what Lineo itself put into their context."""

from datetime import datetime

from sqlalchemy import Column, DateTime, Integer, String

from src.db.models.base import Base


class TokenUsage(Base):
    """The tokens of one agent reply, filed under the task / activity / brainstorm of that moment.

    Attributes:
        id (int): Primary key.
        message_id (str): The client's message id (one row per reply, whatever the repeats).
        agent_id (int | None): Agent that replied.
        task_id (int | None): Task at that moment.
        activity_id (int | None): Activity in progress at that moment.
        brainstorm_id (int | None): Brainstorm, for replies outside tasks.
        model (str | None): Model that replied.
        input / output (int): Fresh input and output tokens.
        cache_read / cache_write (int): Input read from / written to the prompt cache.
        reasoning (int): Reasoning tokens (part of the output for Claude, separate for opencode).
        ts (datetime): When the reply was written.
    """
    __tablename__ = "token_usage"

    id = Column(Integer, primary_key=True)
    message_id = Column(String(128), nullable=False, unique=True)
    # plain ids, no foreign keys: usage is history and must not block deleting agents or tasks
    agent_id = Column(Integer, nullable=True, index=True)
    task_id = Column(Integer, nullable=True, index=True)
    activity_id = Column(Integer, nullable=True, index=True)
    brainstorm_id = Column(Integer, nullable=True, index=True)
    model = Column(String(128), nullable=True)
    input = Column(Integer, nullable=False, default=0)
    output = Column(Integer, nullable=False, default=0)
    cache_read = Column(Integer, nullable=False, default=0)
    cache_write = Column(Integer, nullable=False, default=0)
    reasoning = Column(Integer, nullable=False, default=0)
    ts = Column(DateTime, nullable=False, default=datetime.utcnow, index=True)


class LineoTraffic(Base):
    """Text Lineo exchanged with an agent: what it put into the context, what the agent wrote to it.

    `direction` "in" is context Lineo added (session start, notices, tool results), "out" what the agent
    wrote to Lineo (tool arguments). Tokens are estimated from the text. Outside tasks it is filed
    under the brainstorm of that moment.
    """
    __tablename__ = "lineo_traffic"

    id = Column(Integer, primary_key=True)
    agent_id = Column(Integer, nullable=True, index=True)
    task_id = Column(Integer, nullable=True, index=True)
    activity_id = Column(Integer, nullable=True, index=True)
    brainstorm_id = Column(Integer, nullable=True, index=True)
    direction = Column(String(4), nullable=False)
    kind = Column(String(32), nullable=False)  # session_start, notice, tool
    tool = Column(String(64), nullable=True)
    chars = Column(Integer, nullable=False, default=0)
    tokens = Column(Integer, nullable=False, default=0)
    ts = Column(DateTime, nullable=False, default=datetime.utcnow, index=True)
