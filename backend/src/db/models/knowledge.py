"""Knowledge pages: what is known about a topic of the project, compiled by agents as they finish tasks."""

from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy import false as sa_false

from src.db.models.base import Base

PAGE_ITEM_KINDS = ("decision", "pitfall", "code", "question")


class KnowledgePage(Base):
    """A page about one topic (a component, a concept, a choice): the manual, where tasks are the diary.

    Attributes:
        id (int): Primary key.
        title (str): The topic.
        workspace (str | None): Repository it belongs to.
        what (str | None): What it is, in a few lines.
        how (str | None): How it works now.
        outdated (bool): No longer holds (replaced or removed): kept, but not given to agents.
        created_at (datetime): Creation time.
        updated_at (datetime): Last revision.
        updated_by_agent_id (int | None): Agent of the last revision.
        updated_by_task_id (int | None): Task whose finishing produced the last revision.
    """
    __tablename__ = "knowledge_pages"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    workspace = Column(String(255), nullable=True, index=True)
    what = Column(Text, nullable=True)
    how = Column(Text, nullable=True)
    outdated = Column(Boolean, nullable=False, default=False, server_default=sa_false())
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    # no foreign keys to agents/tasks: revisions keep the history, and pages outlive both
    updated_by_agent_id = Column(Integer, nullable=True)
    updated_by_task_id = Column(Integer, nullable=True)


class PageItem(Base):
    """A decision (with its why), a pitfall, a pointer into the code, or an open question of a page.

    Attributes:
        id (int): Primary key.
        page_id (int): Page it belongs to.
        kind (str): One of `PAGE_ITEM_KINDS`.
        text (str): The item.
        resolved (bool): A question answered (or a pitfall fixed): kept, shown as closed.
        task_id (int | None): Task it comes from.
        brainstorm_id (int | None): Brainstorm it comes from.
        created_at (datetime): When it was added.
    """
    __tablename__ = "page_items"

    id = Column(Integer, primary_key=True)
    page_id = Column(Integer, ForeignKey("knowledge_pages.id", ondelete="CASCADE"), index=True, nullable=False)
    kind = Column(String(16), nullable=False)
    text = Column(Text, nullable=False)
    resolved = Column(Boolean, nullable=False, default=False, server_default=sa_false())
    task_id = Column(Integer, nullable=True)
    brainstorm_id = Column(Integer, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class PageRevision(Base):
    """One change to a page: who, from which task, and what changed."""
    __tablename__ = "page_revisions"

    id = Column(Integer, primary_key=True)
    page_id = Column(Integer, ForeignKey("knowledge_pages.id", ondelete="CASCADE"), index=True, nullable=False)
    task_id = Column(Integer, nullable=True, index=True)
    agent_id = Column(Integer, nullable=True)
    change = Column(Text, nullable=False, default="")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
