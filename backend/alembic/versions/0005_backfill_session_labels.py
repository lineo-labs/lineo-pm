"""Backfill `session` labels on existing tasks from the agents that worked on them.

Revision ID: 0005
Revises: 0004
"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    agents = {row.id: row for row in bind.execute(sa.text("SELECT id, key, parent_agent_id FROM agents"))}

    def root_key(agent_id: int) -> str | None:
        agent, seen = agents.get(agent_id), set()
        while agent is not None and agent.parent_agent_id and agent.parent_agent_id not in seen:
            seen.add(agent.id)
            agent = agents.get(agent.parent_agent_id) or agent
            if agent.id in seen:
                break
        return agent.key.split(":")[0] if agent is not None else None

    pairs = bind.execute(sa.text(
        "SELECT DISTINCT task_id, agent_id FROM agent_events WHERE task_id IS NOT NULL AND agent_id IS NOT NULL"
    )).fetchall()
    existing = {(r.task_id, r.value) for r in bind.execute(
        sa.text("SELECT task_id, value FROM task_labels WHERE key = 'session'"))}
    for task_id, agent_id in pairs:
        session = root_key(agent_id)
        if session and (task_id, session) not in existing:
            existing.add((task_id, session))
            bind.execute(sa.text(
                "INSERT INTO task_labels (task_id, key, value, source, created_at) "
                "VALUES (:task_id, 'session', :value, 'auto', CURRENT_TIMESTAMP)"
            ), {"task_id": task_id, "value": session[:255]})


def downgrade() -> None:
    pass
