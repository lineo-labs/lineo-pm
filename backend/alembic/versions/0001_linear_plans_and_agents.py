"""Linear plans and AI agents.

Creates the schema from scratch, or converts a pre-Alembic database
(projects -> scenarios -> tasks + relations/updates) into the linear model:
each project keeps the tasks of its baseline scenario (or of its first
scenario when none is flagged), relations, updates and scenarios are dropped.

Revision ID: 0001
Revises:
"""

import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def _create_agents() -> None:
    op.create_table(
        "agents",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("key", sa.String(255), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("project_id", sa.Integer, sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=True),
        sa.Column("parent_agent_id", sa.Integer, sa.ForeignKey("agents.id", ondelete="SET NULL"), nullable=True),
        sa.Column("current_task_id", sa.Integer, nullable=True),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.Column("last_seen", sa.DateTime, nullable=False),
        sa.Column("last_seen_plan_version", sa.Integer, nullable=False, server_default="0"),
        sa.Column("last_read_message_id", sa.Integer, nullable=False, server_default="0"),
    )
    op.create_index("ix_agents_key", "agents", ["key"], unique=True)
    op.create_index("ix_agents_project_id", "agents", ["project_id"])


def _task_agent_columns() -> list[sa.Column]:
    return [
        sa.Column("assignee_agent_id", sa.Integer, sa.ForeignKey("agents.id", ondelete="SET NULL",
                  name="fk_tasks_assignee_agent"), nullable=True),
        sa.Column("result", sa.Text, nullable=True),
        sa.Column("changed_by", sa.String(16), nullable=False, server_default="human"),
        sa.Column("changed_by_agent_id", sa.Integer, sa.ForeignKey("agents.id", ondelete="SET NULL",
                  name="fk_tasks_changed_by_agent"), nullable=True),
        sa.Column("created_at_version", sa.Integer, nullable=False, server_default="0"),
        sa.Column("changed_at_version", sa.Integer, nullable=False, server_default="0"),
        sa.Column("deleted_at_version", sa.Integer, nullable=True),
    ]


def _create_activity_tables() -> None:
    op.create_table(
        "agent_events",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("project_id", sa.Integer, sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("agent_id", sa.Integer, sa.ForeignKey("agents.id", ondelete="SET NULL"), nullable=True),
        sa.Column("task_id", sa.Integer, sa.ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True),
        sa.Column("type", sa.String(32), nullable=False),
        sa.Column("summary", sa.Text, nullable=False),
        sa.Column("payload", sa.JSON, nullable=False),
        sa.Column("ts", sa.DateTime, nullable=False),
    )
    op.create_index("ix_agent_events_project_id", "agent_events", ["project_id"])
    op.create_index("ix_agent_events_agent_id", "agent_events", ["agent_id"])
    op.create_index("ix_agent_events_ts", "agent_events", ["ts"])
    op.create_table(
        "messages",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("project_id", sa.Integer, sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("from_agent_id", sa.Integer, sa.ForeignKey("agents.id", ondelete="SET NULL"), nullable=True),
        sa.Column("to_agent_id", sa.Integer, sa.ForeignKey("agents.id", ondelete="SET NULL"), nullable=True),
        sa.Column("task_id", sa.Integer, sa.ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True),
        sa.Column("sender", sa.String(16), nullable=False),
        sa.Column("body", sa.Text, nullable=False),
        sa.Column("created_at", sa.DateTime, nullable=False),
    )
    op.create_index("ix_messages_project_id", "messages", ["project_id"])


def _create_fresh() -> None:
    op.create_table(
        "projects",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("description", sa.Text, nullable=True),
        sa.Column("goal", sa.Text, nullable=True),
        sa.Column("plan_version", sa.Integer, nullable=False, server_default="0"),
        sa.Column("start_date", sa.Date, nullable=True),
        sa.Column("end_date", sa.Date, nullable=True),
    )
    op.create_index("ix_projects_id", "projects", ["id"])
    op.create_table(
        "milestones",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("project_id", sa.Integer, sa.ForeignKey("projects.id"), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description", sa.Text, nullable=True),
        sa.Column("target_date", sa.Date, nullable=False),
    )
    op.create_index("ix_milestones_project_id", "milestones", ["project_id"])
    _create_agents()
    op.create_table(
        "tasks",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("project_id", sa.Integer, sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description", sa.Text, nullable=True),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("order_index", sa.Integer, nullable=False),
        *_task_agent_columns(),
        sa.Column("actual_start", sa.DateTime, nullable=True),
        sa.Column("actual_end", sa.DateTime, nullable=True),
    )
    op.create_index("ix_tasks_project_id", "tasks", ["project_id"])
    _create_activity_tables()


def _convert_legacy(bind) -> None:
    op.drop_table("relations")
    op.drop_table("updates")

    with op.batch_alter_table("projects") as batch:
        batch.add_column(sa.Column("goal", sa.Text, nullable=True))
        batch.add_column(sa.Column("plan_version", sa.Integer, nullable=False, server_default="1"))
        batch.alter_column("start_date", existing_type=sa.Date, nullable=True)
        batch.alter_column("end_date", existing_type=sa.Date, nullable=True)

    _create_agents()

    # keep one scenario per project: the baseline, or the first one
    scenarios = bind.execute(sa.text("SELECT id, project_id, is_baseline FROM scenarios ORDER BY id")).fetchall()
    keep: dict[int, int] = {}
    for scenario_id, project_id, is_baseline in scenarios:
        if project_id not in keep or (is_baseline and not _is_baseline(scenarios, keep[project_id])):
            keep[project_id] = scenario_id
    kept = list(keep.values()) or [-1]

    with op.batch_alter_table("tasks") as batch:
        batch.add_column(sa.Column("project_id", sa.Integer, nullable=True))
    bind.execute(sa.text("DELETE FROM tasks WHERE scenario_id NOT IN :ids").bindparams(
        sa.bindparam("ids", expanding=True)), {"ids": kept})
    bind.execute(sa.text(
        "UPDATE tasks SET project_id = (SELECT s.project_id FROM scenarios s WHERE s.id = tasks.scenario_id)"
    ))

    with op.batch_alter_table("tasks") as batch:
        for column in ("dependencies", "start_date", "end_date", "adjusted_start", "adjusted_end", "scenario_id"):
            batch.drop_column(column)
        batch.alter_column("project_id", existing_type=sa.Integer, nullable=False)
        batch.create_foreign_key("fk_tasks_project", "projects", ["project_id"], ["id"], ondelete="CASCADE")
        batch.create_index("ix_tasks_project_id", ["project_id"])
        batch.alter_column("actual_start", existing_type=sa.Date, type_=sa.DateTime, existing_nullable=True)
        batch.alter_column("actual_end", existing_type=sa.Date, type_=sa.DateTime, existing_nullable=True)
        for column in _task_agent_columns():
            batch.add_column(column)

    # existing tasks belong to plan version 1
    bind.execute(sa.text("UPDATE tasks SET created_at_version = 1, changed_at_version = 1"))
    op.drop_table("scenarios")
    _create_activity_tables()


def _is_baseline(scenarios, scenario_id: int) -> bool:
    return any(s[0] == scenario_id and s[2] for s in scenarios)


def upgrade() -> None:
    bind = op.get_bind()
    tables = set(sa.inspect(bind).get_table_names())
    if "scenarios" in tables:
        _convert_legacy(bind)
    elif "projects" not in tables:
        _create_fresh()
    else:
        raise RuntimeError("Unrecognised database schema: expected an empty database or the pre-agents schema")


def downgrade() -> None:
    raise NotImplementedError("The linear-plan migration cannot be reverted")
