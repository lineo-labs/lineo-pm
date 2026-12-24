"""Threads (lines of work), their notes and brainstorms; tasks on a thread.

Revision ID: 0007
Revises: 0006
"""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "threads",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("goal", sa.Text, nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="active"),
        sa.Column("workspace", sa.String(255), nullable=True),
        sa.Column("summary", sa.Text, nullable=True),
        sa.Column("summary_updated_at", sa.DateTime, nullable=True),
        sa.Column("summary_by_agent_id", sa.Integer, nullable=True),
        sa.Column("created_by_agent_id", sa.Integer, nullable=True),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime, nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_threads_id", "threads", ["id"])
    op.create_index("ix_threads_workspace", "threads", ["workspace"])
    op.create_table(
        "thread_notes",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("thread_id", sa.Integer, sa.ForeignKey("threads.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False, server_default="question"),
        sa.Column("text", sa.Text, nullable=False),
        sa.Column("resolved", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("agent_id", sa.Integer, nullable=True),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_thread_notes_thread_id", "thread_notes", ["thread_id"])
    op.create_table(
        "thread_brainstorms",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("thread_id", sa.Integer, sa.ForeignKey("threads.id", ondelete="CASCADE"), nullable=False),
        sa.Column("brainstorm_id", sa.Integer, sa.ForeignKey("brainstorms.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("thread_id", "brainstorm_id", name="uq_thread_brainstorms"),
    )
    op.create_index("ix_thread_brainstorms_thread_id", "thread_brainstorms", ["thread_id"])
    op.create_index("ix_thread_brainstorms_brainstorm_id", "thread_brainstorms", ["brainstorm_id"])
    with op.batch_alter_table("tasks") as batch:
        batch.add_column(sa.Column("thread_id", sa.Integer, nullable=True))
        batch.add_column(sa.Column("thread_order", sa.Integer, nullable=False, server_default="0"))
        batch.create_foreign_key("fk_tasks_thread", "threads", ["thread_id"], ["id"], ondelete="SET NULL")
        batch.create_index("ix_tasks_thread_id", ["thread_id"])


def downgrade() -> None:
    with op.batch_alter_table("tasks") as batch:
        batch.drop_index("ix_tasks_thread_id")
        batch.drop_constraint("fk_tasks_thread", type_="foreignkey")
        batch.drop_column("thread_order")
        batch.drop_column("thread_id")
    op.drop_table("thread_brainstorms")
    op.drop_table("thread_notes")
    op.drop_table("threads")
