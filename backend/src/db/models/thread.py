"""Threads: lines of work toward a goal, made of tasks (done, in progress, planned)."""

from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint

from src.db.models.base import Base

THREAD_STATUSES = ("active", "paused", "done", "dropped")
THREAD_NOTE_KINDS = ("question", "decision")


class Thread(Base):
    """A line of work that spans tasks, sessions and brainstorms, toward one goal.

    Its tasks are the stops on the line (`Task.thread_id`, ordered by `Task.thread_order`); planned
    work is simply tasks still to do. Agents working on one of its tasks get the goal, the summary
    and the other tasks, and keep the summary current when they finish.

    Attributes:
        id (int): Primary key.
        title (str): Name of the line of work.
        goal (str | None): What "finished" means.
        status (str): One of `THREAD_STATUSES`.
        workspace (str | None): Repository it belongs to.
        summary (str | None): Where we are: what was done and decided.
        missing (str | None): What is still missing, most important first (the map shows it).
        summary_updated_at (datetime | None): When the summary or what is missing last changed.
        summary_by_agent_id (int | None): Agent that wrote it (None for the human).
        created_by_agent_id (int | None): Agent that opened it (None for the human).
        created_at (datetime): Creation time.
        updated_at (datetime): Last change to the thread or one of its tasks.
    """
    __tablename__ = "threads"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    goal = Column(Text, nullable=True)
    status = Column(String(16), nullable=False, default="active")
    workspace = Column(String(255), nullable=True, index=True)
    summary = Column(Text, nullable=True)
    missing = Column(Text, nullable=True)
    summary_updated_at = Column(DateTime, nullable=True)
    # no foreign keys to agents: agents point to tasks that point to threads, keys back would make a cycle
    summary_by_agent_id = Column(Integer, nullable=True)
    created_by_agent_id = Column(Integer, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class ThreadNote(Base):
    """An open question or a decision of a thread.

    Attributes:
        id (int): Primary key.
        thread_id (int): Thread it belongs to.
        kind (str): One of `THREAD_NOTE_KINDS`.
        text (str): The question or the decision.
        resolved (bool): A question that has been answered.
        agent_id (int | None): Agent that wrote it (None for the human).
        created_at (datetime): When it was written.
    """
    __tablename__ = "thread_notes"

    id = Column(Integer, primary_key=True)
    thread_id = Column(Integer, ForeignKey("threads.id", ondelete="CASCADE"), index=True, nullable=False)
    kind = Column(String(16), nullable=False, default="question")
    text = Column(Text, nullable=False)
    resolved = Column(Boolean, nullable=False, default=False)
    agent_id = Column(Integer, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class ThreadBrainstorm(Base):
    """A brainstorm that feeds a thread (a discussion can feed several)."""
    __tablename__ = "thread_brainstorms"
    __table_args__ = (UniqueConstraint("thread_id", "brainstorm_id", name="uq_thread_brainstorms"),)

    id = Column(Integer, primary_key=True)
    thread_id = Column(Integer, ForeignKey("threads.id", ondelete="CASCADE"), index=True, nullable=False)
    brainstorm_id = Column(Integer, ForeignKey("brainstorms.id", ondelete="CASCADE"), index=True, nullable=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
