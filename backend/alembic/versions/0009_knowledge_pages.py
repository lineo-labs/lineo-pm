"""Knowledge pages, their items and revisions.

Revision ID: 0009
Revises: 0008
"""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "knowledge_pages",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("workspace", sa.String(255), nullable=True),
        sa.Column("what", sa.Text, nullable=True),
        sa.Column("how", sa.Text, nullable=True),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime, nullable=False, server_default=sa.func.now()),
        sa.Column("updated_by_agent_id", sa.Integer, nullable=True),
        sa.Column("updated_by_task_id", sa.Integer, nullable=True),
    )
    op.create_index("ix_knowledge_pages_id", "knowledge_pages", ["id"])
    op.create_index("ix_knowledge_pages_workspace", "knowledge_pages", ["workspace"])
    op.create_table(
        "page_items",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("page_id", sa.Integer, sa.ForeignKey("knowledge_pages.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("text", sa.Text, nullable=False),
        sa.Column("resolved", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("task_id", sa.Integer, nullable=True),
        sa.Column("brainstorm_id", sa.Integer, nullable=True),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_page_items_page_id", "page_items", ["page_id"])
    op.create_table(
        "page_revisions",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("page_id", sa.Integer, sa.ForeignKey("knowledge_pages.id", ondelete="CASCADE"), nullable=False),
        sa.Column("task_id", sa.Integer, nullable=True),
        sa.Column("agent_id", sa.Integer, nullable=True),
        sa.Column("change", sa.Text, nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_page_revisions_page_id", "page_revisions", ["page_id"])
    op.create_index("ix_page_revisions_task_id", "page_revisions", ["task_id"])


def downgrade() -> None:
    op.drop_table("page_revisions")
    op.drop_table("page_items")
    op.drop_table("knowledge_pages")
