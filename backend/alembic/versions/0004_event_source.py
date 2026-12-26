"""Agent events: which transcript block they come from, stored once. Removes the copies already stored.

Hooks of tools running in parallel read the same piece of the transcript and sent it twice.

Revision ID: 0004
Revises: 0003
"""

import hashlib

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

CHUNK = 500


def upgrade() -> None:
    op.add_column("agent_events", sa.Column("source_id", sa.String(96), nullable=True))
    events = sa.table("agent_events", sa.column("id", sa.Integer), sa.column("type", sa.String),
                      sa.column("payload", sa.JSON), sa.column("source_id", sa.String))
    db = op.get_bind()
    blocks: dict[tuple[str, str], set[str]] = {}  # (message, type) -> its texts: a message may have several
    sources, copies = [], []
    rows = db.execute(sa.select(events.c.id, events.c.type, events.c.payload)
                      .where(events.c.type.in_(("said", "thinking"))).order_by(events.c.id))
    for event_id, kind, payload in rows:
        uuid = (payload or {}).get("uuid")
        if not uuid:
            continue
        seen = blocks.setdefault((uuid, kind), set())
        text = hashlib.sha1(str(payload.get("text")).encode()).hexdigest()
        if text in seen:
            copies.append(event_id)
            continue
        sources.append({"event": event_id, "source": f"{uuid}:{kind}:{len(seen)}"})
        seen.add(text)
    for start in range(0, len(copies), CHUNK):
        db.execute(sa.delete(events).where(events.c.id.in_(copies[start:start + CHUNK])))
    if sources:
        db.execute(sa.update(events).where(events.c.id == sa.bindparam("event"))
                   .values(source_id=sa.bindparam("source")), sources)
    op.create_index("ix_agent_events_source_id", "agent_events", ["source_id"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_agent_events_source_id", "agent_events")
    op.drop_column("agent_events", "source_id")
