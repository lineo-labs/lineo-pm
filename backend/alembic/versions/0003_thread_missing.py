"""Threads: what is still missing, apart from the summary, so the map can show it.

Revision ID: 0003
Revises: 0002
"""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("threads", sa.Column("missing", sa.Text, nullable=True))


def downgrade() -> None:
    op.drop_column("threads", "missing")
