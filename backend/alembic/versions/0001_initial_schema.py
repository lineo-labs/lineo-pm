"""Initial schema: tasks, activities, agents, brainstorms, threads, knowledge pages, token usage.

Revision ID: 0001
Revises:
"""

import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "brainstorms",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=True),
        sa.Column("workspace", sa.String(length=255), nullable=True),
        sa.Column("session", sa.String(length=255), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("created_by_agent_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("distilled_until", sa.Integer(), server_default="0", nullable=False),
        sa.Column("distilled_at", sa.DateTime(), nullable=True),
        sa.Column("nudged_at_event", sa.Integer(), server_default="0", nullable=False),
        sa.PrimaryKeyConstraint("id")
    )
    with op.batch_alter_table("brainstorms") as batch_op:
        batch_op.create_index("ix_brainstorms_id", ["id"], unique=False)
        batch_op.create_index("ix_brainstorms_session", ["session"], unique=False)
        batch_op.create_index("ix_brainstorms_workspace", ["workspace"], unique=False)

    op.create_table(
        "knowledge_pages",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("workspace", sa.String(length=255), nullable=True),
        sa.Column("what", sa.Text(), nullable=True),
        sa.Column("how", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("updated_by_agent_id", sa.Integer(), nullable=True),
        sa.Column("updated_by_task_id", sa.Integer(), nullable=True),
        sa.PrimaryKeyConstraint("id")
    )
    with op.batch_alter_table("knowledge_pages") as batch_op:
        batch_op.create_index("ix_knowledge_pages_id", ["id"], unique=False)
        batch_op.create_index("ix_knowledge_pages_workspace", ["workspace"], unique=False)

    op.create_table(
        "lineo_traffic",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("agent_id", sa.Integer(), nullable=True),
        sa.Column("task_id", sa.Integer(), nullable=True),
        sa.Column("activity_id", sa.Integer(), nullable=True),
        sa.Column("brainstorm_id", sa.Integer(), nullable=True),
        sa.Column("direction", sa.String(length=4), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("tool", sa.String(length=64), nullable=True),
        sa.Column("chars", sa.Integer(), nullable=False),
        sa.Column("tokens", sa.Integer(), nullable=False),
        sa.Column("ts", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id")
    )
    with op.batch_alter_table("lineo_traffic") as batch_op:
        batch_op.create_index("ix_lineo_traffic_activity_id", ["activity_id"], unique=False)
        batch_op.create_index("ix_lineo_traffic_agent_id", ["agent_id"], unique=False)
        batch_op.create_index("ix_lineo_traffic_brainstorm_id", ["brainstorm_id"], unique=False)
        batch_op.create_index("ix_lineo_traffic_task_id", ["task_id"], unique=False)
        batch_op.create_index("ix_lineo_traffic_ts", ["ts"], unique=False)

    op.create_table(
        "threads",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("goal", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("workspace", sa.String(length=255), nullable=True),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("summary_updated_at", sa.DateTime(), nullable=True),
        sa.Column("summary_by_agent_id", sa.Integer(), nullable=True),
        sa.Column("created_by_agent_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id")
    )
    with op.batch_alter_table("threads") as batch_op:
        batch_op.create_index("ix_threads_id", ["id"], unique=False)
        batch_op.create_index("ix_threads_workspace", ["workspace"], unique=False)

    op.create_table(
        "token_usage",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("message_id", sa.String(length=128), nullable=False),
        sa.Column("agent_id", sa.Integer(), nullable=True),
        sa.Column("task_id", sa.Integer(), nullable=True),
        sa.Column("activity_id", sa.Integer(), nullable=True),
        sa.Column("brainstorm_id", sa.Integer(), nullable=True),
        sa.Column("model", sa.String(length=128), nullable=True),
        sa.Column("input", sa.Integer(), nullable=False),
        sa.Column("output", sa.Integer(), nullable=False),
        sa.Column("cache_read", sa.Integer(), nullable=False),
        sa.Column("cache_write", sa.Integer(), nullable=False),
        sa.Column("reasoning", sa.Integer(), nullable=False),
        sa.Column("ts", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("message_id")
    )
    with op.batch_alter_table("token_usage") as batch_op:
        batch_op.create_index("ix_token_usage_activity_id", ["activity_id"], unique=False)
        batch_op.create_index("ix_token_usage_agent_id", ["agent_id"], unique=False)
        batch_op.create_index("ix_token_usage_brainstorm_id", ["brainstorm_id"], unique=False)
        batch_op.create_index("ix_token_usage_task_id", ["task_id"], unique=False)
        batch_op.create_index("ix_token_usage_ts", ["ts"], unique=False)

    op.create_table(
        "page_items",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("page_id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("resolved", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("task_id", sa.Integer(), nullable=True),
        sa.Column("brainstorm_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["page_id"], ["knowledge_pages.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id")
    )
    with op.batch_alter_table("page_items") as batch_op:
        batch_op.create_index("ix_page_items_page_id", ["page_id"], unique=False)

    op.create_table(
        "page_revisions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("page_id", sa.Integer(), nullable=False),
        sa.Column("task_id", sa.Integer(), nullable=True),
        sa.Column("agent_id", sa.Integer(), nullable=True),
        sa.Column("change", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["page_id"], ["knowledge_pages.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id")
    )
    with op.batch_alter_table("page_revisions") as batch_op:
        batch_op.create_index("ix_page_revisions_page_id", ["page_id"], unique=False)
        batch_op.create_index("ix_page_revisions_task_id", ["task_id"], unique=False)

    op.create_table(
        "tasks",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("version", sa.Integer(), server_default="0", nullable=False),
        sa.Column("status", sa.String(length=16), server_default="todo", nullable=False),
        sa.Column("workspace", sa.String(length=255), nullable=True),
        sa.Column("created_by", sa.String(length=16), server_default="human", nullable=False),
        sa.Column("created_by_agent_id", sa.Integer(), nullable=True),
        sa.Column("owner_agent_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("edited_at_version", sa.Integer(), server_default="0", nullable=False),
        sa.Column("brainstorm_id", sa.Integer(), nullable=True),
        sa.Column("thread_id", sa.Integer(), nullable=True),
        sa.Column("thread_order", sa.Integer(), server_default="0", nullable=False),
        sa.ForeignKeyConstraint(["brainstorm_id"], ["brainstorms.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["created_by_agent_id"], ["agents.id"], ondelete="SET NULL", use_alter=True),
        sa.ForeignKeyConstraint(["owner_agent_id"], ["agents.id"], ondelete="SET NULL", use_alter=True),
        sa.ForeignKeyConstraint(["thread_id"], ["threads.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id")
    )
    with op.batch_alter_table("tasks") as batch_op:
        batch_op.create_index("ix_tasks_id", ["id"], unique=False)
        batch_op.create_index("ix_tasks_thread_id", ["thread_id"], unique=False)
        batch_op.create_index("ix_tasks_workspace", ["workspace"], unique=False)

    op.create_table(
        "thread_brainstorms",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("thread_id", sa.Integer(), nullable=False),
        sa.Column("brainstorm_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["brainstorm_id"], ["brainstorms.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["thread_id"], ["threads.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("thread_id", "brainstorm_id", name="uq_thread_brainstorms")
    )
    with op.batch_alter_table("thread_brainstorms") as batch_op:
        batch_op.create_index("ix_thread_brainstorms_brainstorm_id", ["brainstorm_id"], unique=False)
        batch_op.create_index("ix_thread_brainstorms_thread_id", ["thread_id"], unique=False)

    op.create_table(
        "thread_notes",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("thread_id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("resolved", sa.Boolean(), nullable=False),
        sa.Column("agent_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["thread_id"], ["threads.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id")
    )
    with op.batch_alter_table("thread_notes") as batch_op:
        batch_op.create_index("ix_thread_notes_thread_id", ["thread_id"], unique=False)

    op.create_table(
        "agents",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("key", sa.String(length=255), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("workspace", sa.String(length=255), nullable=True),
        sa.Column("branch", sa.String(length=255), nullable=True),
        sa.Column("model", sa.String(length=128), nullable=True),
        sa.Column("task_id", sa.Integer(), nullable=True),
        sa.Column("parent_agent_id", sa.Integer(), nullable=True),
        sa.Column("current_activity_id", sa.Integer(), nullable=True),
        sa.Column("brainstorm_id", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("last_seen", sa.DateTime(), nullable=False),
        sa.Column("last_seen_version", sa.Integer(), nullable=False),
        sa.Column("last_read_message_id", sa.Integer(), nullable=False),
        sa.Column("todos", sa.JSON(), nullable=False),
        sa.Column("todos_updated_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["brainstorm_id"], ["brainstorms.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["parent_agent_id"], ["agents.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id")
    )
    with op.batch_alter_table("agents") as batch_op:
        batch_op.create_index("ix_agents_id", ["id"], unique=False)
        batch_op.create_index("ix_agents_key", ["key"], unique=True)
        batch_op.create_index("ix_agents_task_id", ["task_id"], unique=False)

    # tasks and agents reference each other: where ALTER is supported the keys marked `use_alter`
    # are not part of CREATE TABLE and are added now that both tables exist (SQLite has them inline)
    if op.get_bind().dialect.supports_alter:
        op.create_foreign_key("fk_tasks_created_by_agent", "tasks", "agents", ["created_by_agent_id"], ["id"],
                              ondelete="SET NULL")
        op.create_foreign_key("fk_tasks_owner_agent", "tasks", "agents", ["owner_agent_id"], ["id"],
                              ondelete="SET NULL")

    op.create_table(
        "task_labels",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column("key", sa.String(length=64), nullable=False),
        sa.Column("value", sa.String(length=255), nullable=False),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("task_id", "key", "value", name="uq_task_labels")
    )
    with op.batch_alter_table("task_labels") as batch_op:
        batch_op.create_index("ix_task_labels_key_value", ["key", "value"], unique=False)
        batch_op.create_index("ix_task_labels_task_id", ["task_id"], unique=False)

    op.create_table(
        "activities",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("order_index", sa.Integer(), nullable=False),
        sa.Column("assignee_agent_id", sa.Integer(), nullable=True),
        sa.Column("result", sa.Text(), nullable=True),
        sa.Column("changed_by", sa.String(length=16), nullable=False),
        sa.Column("changed_by_agent_id", sa.Integer(), nullable=True),
        sa.Column("created_at_version", sa.Integer(), nullable=False),
        sa.Column("changed_at_version", sa.Integer(), nullable=False),
        sa.Column("deleted_at_version", sa.Integer(), nullable=True),
        sa.Column("actual_start", sa.DateTime(), nullable=True),
        sa.Column("actual_end", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["assignee_agent_id"], ["agents.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["changed_by_agent_id"], ["agents.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id")
    )
    with op.batch_alter_table("activities") as batch_op:
        batch_op.create_index("ix_activities_id", ["id"], unique=False)
        batch_op.create_index("ix_activities_task_id", ["task_id"], unique=False)

    op.create_table(
        "brainstorm_notes",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("brainstorm_id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("agent_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("resolved", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("superseded", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.ForeignKeyConstraint(["agent_id"], ["agents.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["brainstorm_id"], ["brainstorms.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id")
    )
    with op.batch_alter_table("brainstorm_notes") as batch_op:
        batch_op.create_index("ix_brainstorm_notes_brainstorm_id", ["brainstorm_id"], unique=False)

    op.create_table(
        "agent_events",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("task_id", sa.Integer(), nullable=True),
        sa.Column("agent_id", sa.Integer(), nullable=True),
        sa.Column("activity_id", sa.Integer(), nullable=True),
        sa.Column("brainstorm_id", sa.Integer(), nullable=True),
        sa.Column("type", sa.String(length=32), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("ts", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["activity_id"], ["activities.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["agent_id"], ["agents.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["brainstorm_id"], ["brainstorms.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id")
    )
    with op.batch_alter_table("agent_events") as batch_op:
        batch_op.create_index("ix_agent_events_agent_id", ["agent_id"], unique=False)
        batch_op.create_index("ix_agent_events_brainstorm_id", ["brainstorm_id"], unique=False)
        batch_op.create_index("ix_agent_events_id", ["id"], unique=False)
        batch_op.create_index("ix_agent_events_task_id", ["task_id"], unique=False)
        batch_op.create_index("ix_agent_events_ts", ["ts"], unique=False)

    op.create_table(
        "messages",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column("from_agent_id", sa.Integer(), nullable=True),
        sa.Column("to_agent_id", sa.Integer(), nullable=True),
        sa.Column("activity_id", sa.Integer(), nullable=True),
        sa.Column("sender", sa.String(length=16), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["activity_id"], ["activities.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["from_agent_id"], ["agents.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["to_agent_id"], ["agents.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id")
    )
    with op.batch_alter_table("messages") as batch_op:
        batch_op.create_index("ix_messages_id", ["id"], unique=False)
        batch_op.create_index("ix_messages_task_id", ["task_id"], unique=False)



def downgrade() -> None:
    if op.get_bind().dialect.supports_alter:
        op.drop_constraint("fk_tasks_created_by_agent", "tasks", type_="foreignkey")
        op.drop_constraint("fk_tasks_owner_agent", "tasks", type_="foreignkey")
    for table in (
        "messages",
        "agent_events",
        "brainstorm_notes",
        "activities",
        "task_labels",
        "agents",
        "thread_notes",
        "thread_brainstorms",
        "tasks",
        "page_revisions",
        "page_items",
        "token_usage",
        "threads",
        "lineo_traffic",
        "knowledge_pages",
        "brainstorms",
    ):
        op.drop_table(table)
