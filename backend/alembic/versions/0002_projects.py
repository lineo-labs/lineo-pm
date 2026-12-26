"""Projects: what each workspace is, shown at the top of its map.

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
    op.create_table(
        "projects",
        sa.Column("workspace", sa.String(255), primary_key=True),
        sa.Column("about", sa.Text, nullable=False),
        sa.Column("updated_at", sa.DateTime, nullable=False),
        sa.Column("updated_by_agent_id", sa.Integer, nullable=True),
    )


def downgrade() -> None:
    op.drop_table("projects")
