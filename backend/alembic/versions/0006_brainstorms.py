"""Brainstorms (conversations outside tasks) and their notes.

Revision ID: 0006
Revises: 0005
"""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "brainstorms",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("title", sa.String(255), nullable=True),
        sa.Column("workspace", sa.String(255), nullable=True),
        sa.Column("session", sa.String(255), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="open"),
        sa.Column("created_by_agent_id", sa.Integer, nullable=True),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime, nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_brainstorms_id", "brainstorms", ["id"])
    op.create_index("ix_brainstorms_workspace", "brainstorms", ["workspace"])
    op.create_index("ix_brainstorms_session", "brainstorms", ["session"])
    op.create_table(
        "brainstorm_notes",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("brainstorm_id", sa.Integer, sa.ForeignKey("brainstorms.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False, server_default="idea"),
        sa.Column("text", sa.Text, nullable=False),
        sa.Column("agent_id", sa.Integer, sa.ForeignKey("agents.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_brainstorm_notes_brainstorm_id", "brainstorm_notes", ["brainstorm_id"])
    with op.batch_alter_table("agent_events") as batch:
        batch.add_column(sa.Column("brainstorm_id", sa.Integer, nullable=True))
        batch.create_foreign_key("fk_agent_events_brainstorm", "brainstorms", ["brainstorm_id"], ["id"],
                                 ondelete="SET NULL")
        batch.create_index("ix_agent_events_brainstorm_id", ["brainstorm_id"])
    with op.batch_alter_table("agents") as batch:
        batch.add_column(sa.Column("brainstorm_id", sa.Integer, nullable=True))
        batch.create_foreign_key("fk_agents_brainstorm", "brainstorms", ["brainstorm_id"], ["id"], ondelete="SET NULL")
    with op.batch_alter_table("tasks") as batch:
        batch.add_column(sa.Column("brainstorm_id", sa.Integer, nullable=True))
        batch.create_foreign_key("fk_tasks_brainstorm", "brainstorms", ["brainstorm_id"], ["id"], ondelete="SET NULL")


def downgrade() -> None:
    with op.batch_alter_table("tasks") as batch:
        batch.drop_constraint("fk_tasks_brainstorm", type_="foreignkey")
        batch.drop_column("brainstorm_id")
    with op.batch_alter_table("agents") as batch:
        batch.drop_constraint("fk_agents_brainstorm", type_="foreignkey")
        batch.drop_column("brainstorm_id")
    with op.batch_alter_table("agent_events") as batch:
        batch.drop_index("ix_agent_events_brainstorm_id")
        batch.drop_constraint("fk_agent_events_brainstorm", type_="foreignkey")
        batch.drop_column("brainstorm_id")
    op.drop_table("brainstorm_notes")
    op.drop_table("brainstorms")
