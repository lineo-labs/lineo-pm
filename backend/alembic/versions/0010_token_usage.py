"""Token usage per agent reply, and Lineo's own traffic with agents.

Revision ID: 0010
Revises: 0009
"""

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "token_usage",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("message_id", sa.String(128), nullable=False, unique=True),
        sa.Column("agent_id", sa.Integer, nullable=True),
        sa.Column("task_id", sa.Integer, nullable=True),
        sa.Column("activity_id", sa.Integer, nullable=True),
        sa.Column("brainstorm_id", sa.Integer, nullable=True),
        sa.Column("model", sa.String(128), nullable=True),
        sa.Column("input", sa.Integer, nullable=False, server_default="0"),
        sa.Column("output", sa.Integer, nullable=False, server_default="0"),
        sa.Column("cache_read", sa.Integer, nullable=False, server_default="0"),
        sa.Column("cache_write", sa.Integer, nullable=False, server_default="0"),
        sa.Column("reasoning", sa.Integer, nullable=False, server_default="0"),
        sa.Column("ts", sa.DateTime, nullable=False, server_default=sa.func.now()),
    )
    for column in ("agent_id", "task_id", "activity_id", "brainstorm_id", "ts"):
        op.create_index(f"ix_token_usage_{column}", "token_usage", [column])
    op.create_table(
        "lineo_traffic",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("agent_id", sa.Integer, nullable=True),
        sa.Column("task_id", sa.Integer, nullable=True),
        sa.Column("activity_id", sa.Integer, nullable=True),
        sa.Column("direction", sa.String(4), nullable=False),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("tool", sa.String(64), nullable=True),
        sa.Column("chars", sa.Integer, nullable=False, server_default="0"),
        sa.Column("tokens", sa.Integer, nullable=False, server_default="0"),
        sa.Column("ts", sa.DateTime, nullable=False, server_default=sa.func.now()),
    )
    for column in ("agent_id", "task_id", "activity_id", "ts"):
        op.create_index(f"ix_lineo_traffic_{column}", "lineo_traffic", [column])


def downgrade() -> None:
    op.drop_table("lineo_traffic")
    op.drop_table("token_usage")
