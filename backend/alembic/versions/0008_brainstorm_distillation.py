"""Brainstorm distillation: summary and cursor; resolved questions and superseded ideas.

Revision ID: 0008
Revises: 0007
"""

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("brainstorms") as batch:
        batch.add_column(sa.Column("summary", sa.Text, nullable=True))
        batch.add_column(sa.Column("distilled_until", sa.Integer, nullable=False, server_default="0"))
        batch.add_column(sa.Column("distilled_at", sa.DateTime, nullable=True))
        batch.add_column(sa.Column("nudged_at_event", sa.Integer, nullable=False, server_default="0"))
    with op.batch_alter_table("brainstorm_notes") as batch:
        batch.add_column(sa.Column("resolved", sa.Boolean, nullable=False, server_default=sa.false()))
        batch.add_column(sa.Column("superseded", sa.Boolean, nullable=False, server_default=sa.false()))


def downgrade() -> None:
    with op.batch_alter_table("brainstorm_notes") as batch:
        batch.drop_column("superseded")
        batch.drop_column("resolved")
    with op.batch_alter_table("brainstorms") as batch:
        batch.drop_column("nudged_at_event")
        batch.drop_column("distilled_at")
        batch.drop_column("distilled_until")
        batch.drop_column("summary")
