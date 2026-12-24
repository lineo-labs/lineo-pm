"""Lineo's traffic outside tasks is filed under the brainstorm of that moment.

Revision ID: 0011
Revises: 0010
"""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("lineo_traffic", sa.Column("brainstorm_id", sa.Integer, nullable=True))
    op.create_index("ix_lineo_traffic_brainstorm_id", "lineo_traffic", ["brainstorm_id"])


def downgrade() -> None:
    op.drop_index("ix_lineo_traffic_brainstorm_id", "lineo_traffic")
    op.drop_column("lineo_traffic", "brainstorm_id")
