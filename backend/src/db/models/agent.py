"""Database model for AI agents working on the board.

Agents form a tree: a master session spawns subagents (`parent_agent_id`).
An agent works on at most one task at a time (`task_id`); subagents join
their master's task.
`key` is the client-side identity (e.g. the Claude Code session id, or
`<session>:<subagent id>` for subagents) used by hooks and MCP tools.
"""

from datetime import datetime

from sqlalchemy import JSON, Column, DateTime, ForeignKey, Integer, String

from src.db.models.base import Base


class Agent(Base):
    """Represent an AI agent session.

    Attributes:
        id (int): Primary key.
        key (str): Unique client-side identity.
        name (str): Display name (e.g. "claude", "Explore").
        kind (str): Client kind ("claude", "opencode", ...).
        workspace (str | None): Repository the agent runs in.
        branch (str | None): Git branch the agent works on.
        model (str | None): Model the agent runs on.
        task_id (int | None): Task the agent is working on.
        parent_agent_id (int | None): Master agent, for subagents.
        current_activity_id (int | None): Activity the agent is working on.
        brainstorm_id (int | None): Brainstorm its conversation outside tasks goes to.
        status (str): "active", "idle" or "done".
        last_seen (datetime): Last activity timestamp.
        last_seen_version (int): Task version the agent was last told about.
        last_read_message_id (int): Cursor over the task's messages.
        todos (list): The agent's own to-do list (from its TodoWrite tool), latest snapshot.
        todos_updated_at (datetime | None): When the to-do list last changed.
    """
    __tablename__ = "agents"

    id = Column(Integer, primary_key=True, index=True)
    key = Column(String(255), unique=True, nullable=False, index=True)
    name = Column(String(255), nullable=False)
    kind = Column(String(32), nullable=False, default="claude")
    workspace = Column(String(255), nullable=True)
    branch = Column(String(255), nullable=True)
    model = Column(String(128), nullable=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="SET NULL"), index=True, nullable=True)
    parent_agent_id = Column(Integer, ForeignKey("agents.id", ondelete="SET NULL"), nullable=True)
    # plain integer (no FK) to avoid an agents <-> activities cycle; cleared when an activity is removed
    current_activity_id = Column(Integer, nullable=True)
    brainstorm_id = Column(Integer, ForeignKey("brainstorms.id", ondelete="SET NULL"), nullable=True)
    status = Column(String(16), nullable=False, default="active")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    last_seen = Column(DateTime, nullable=False, default=datetime.utcnow)
    last_seen_version = Column(Integer, nullable=False, default=0)
    last_read_message_id = Column(Integer, nullable=False, default=0)
    todos = Column(JSON, nullable=False, default=list)
    todos_updated_at = Column(DateTime, nullable=True)
