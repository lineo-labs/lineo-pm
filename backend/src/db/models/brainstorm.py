"""Brainstorms: exploratory conversations outside tasks, and the ideas that come out of them."""

from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text

from src.db.models.base import Base

BRAINSTORM_STATUSES = ("open", "archived")
NOTE_KINDS = ("idea", "decision", "question", "reference")


class Brainstorm(Base):
    """A conversation with the human that is not work yet: research, ideas, taking stock.

    The conversation (prompt / said / thinking events) an agent has outside an open task is
    filed under the session's brainstorm; the agent titles it and notes what comes out of it.

    Attributes:
        id (int): Primary key.
        title (str | None): Topic, set by the agent once it is clear (None while provisional).
        workspace (str | None): Repository the conversation happened in.
        session (str | None): Client session id of the master agent.
        status (str): One of `BRAINSTORM_STATUSES`.
        created_by_agent_id (int | None): Agent whose conversation started it.
        created_at (datetime): Creation time.
        updated_at (datetime): Last conversation or note.
    """
    __tablename__ = "brainstorms"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=True)
    workspace = Column(String(255), nullable=True, index=True)
    session = Column(String(255), nullable=True, index=True)
    status = Column(String(16), nullable=False, default="open")
    # no foreign key: agents point to their brainstorm, a key back would make a cycle
    created_by_agent_id = Column(Integer, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class BrainstormNote(Base):
    """Something worth keeping from a brainstorm.

    Attributes:
        id (int): Primary key.
        brainstorm_id (int): Brainstorm it came from.
        kind (str): One of `NOTE_KINDS`.
        text (str): The idea, decision, open question or reference (a URL, a paper, a file).
        agent_id (int | None): Agent that wrote it (None for the human).
        created_at (datetime): When it was noted.
    """
    __tablename__ = "brainstorm_notes"

    id = Column(Integer, primary_key=True)
    brainstorm_id = Column(Integer, ForeignKey("brainstorms.id", ondelete="CASCADE"), index=True, nullable=False)
    kind = Column(String(16), nullable=False, default="idea")
    text = Column(Text, nullable=False)
    agent_id = Column(Integer, ForeignKey("agents.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
