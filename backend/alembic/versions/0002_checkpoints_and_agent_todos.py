"""Checkpoints on plan steps and agents' own to-do lists.

Revision ID: 0002
Revises: 0001
"""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("tasks") as batch:
        batch.add_column(sa.Column("checkpoint", sa.Boolean, nullable=False, server_default=sa.false()))
        batch.add_column(sa.Column("approval_status", sa.String(16), nullable=True))
        batch.add_column(sa.Column("approval_requested_by_agent_id", sa.Integer, nullable=True))
        batch.add_column(sa.Column("approval_requested_at", sa.DateTime, nullable=True))
        batch.add_column(sa.Column("approval_note", sa.Text, nullable=True))
        batch.create_foreign_key("fk_tasks_approval_agent", "agents", ["approval_requested_by_agent_id"], ["id"],
                                 ondelete="SET NULL")
    with op.batch_alter_table("agents") as batch:
        batch.add_column(sa.Column("todos", sa.JSON, nullable=False, server_default="[]"))
        batch.add_column(sa.Column("todos_updated_at", sa.DateTime, nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("agents") as batch:
        batch.drop_column("todos_updated_at")
        batch.drop_column("todos")
    with op.batch_alter_table("tasks") as batch:
        batch.drop_constraint("fk_tasks_approval_agent", type_="foreignkey")
        for column in ("approval_note", "approval_requested_at", "approval_requested_by_agent_id",
                       "approval_status", "checkpoint"):
            batch.drop_column(column)
