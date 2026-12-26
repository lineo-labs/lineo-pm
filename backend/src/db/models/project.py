"""What a project (a workspace) is, in a couple of sentences: the first line of its map."""

from datetime import datetime

from sqlalchemy import Column, DateTime, Integer, String, Text

from src.db.models.base import Base


class Project(Base):
    """The description of a workspace, written by an agent that knows it or by the human.

    Attributes:
        workspace (str): Primary key, the repository name used everywhere else.
        about (str): What the project is, in one or two sentences.
        updated_at (datetime): Last rewrite.
        updated_by_agent_id (int | None): Agent that wrote it (None for the human).
    """
    __tablename__ = "projects"

    workspace = Column(String(255), primary_key=True)
    about = Column(Text, nullable=False)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_by_agent_id = Column(Integer, nullable=True)
