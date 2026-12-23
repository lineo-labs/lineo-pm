"""Board of tasks: projects become tasks, plan steps become activities.

- `tasks` (plan steps) -> `activities`, `projects` -> `tasks`
- `project_id` -> `task_id` everywhere; old step references -> `activity_id`
- a task gets a status (derived from its activities), a workspace and its author
- the project goal is merged into the task description; milestones are dropped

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
    bind = op.get_bind()
    postgres = bind.dialect.name == "postgresql"

    op.drop_table("milestones")
    op.rename_table("tasks", "activities")
    op.rename_table("projects", "tasks")

    # --- tasks (ex projects)
    with op.batch_alter_table("tasks") as batch:
        batch.alter_column("name", new_column_name="title", existing_type=sa.String(255), existing_nullable=False)
        batch.alter_column("plan_version", new_column_name="version", existing_type=sa.Integer, existing_nullable=False)
        batch.add_column(sa.Column("status", sa.String(16), nullable=False, server_default="todo"))
        batch.add_column(sa.Column("workspace", sa.String(255), nullable=True))
        batch.add_column(sa.Column("created_by", sa.String(16), nullable=False, server_default="human"))
        batch.add_column(sa.Column("created_by_agent_id", sa.Integer, nullable=True))
        batch.add_column(sa.Column("owner_agent_id", sa.Integer, nullable=True))
        batch.add_column(sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.func.now()))
        batch.add_column(sa.Column("updated_at", sa.DateTime, nullable=False, server_default=sa.func.now()))
        batch.add_column(sa.Column("summary", sa.Text, nullable=True))
        batch.add_column(sa.Column("edited_at_version", sa.Integer, nullable=False, server_default="0"))
    bind.execute(sa.text(
        "UPDATE tasks SET description = CASE "
        " WHEN goal IS NULL OR goal = '' THEN description "
        " WHEN description IS NULL OR description = '' THEN goal "
        " ELSE goal || '\n\n' || description END"
    ))
    live = "FROM activities a WHERE a.project_id = tasks.id AND a.deleted_at_version IS NULL"
    bind.execute(sa.text(
        "UPDATE tasks SET status = CASE "
        f" WHEN EXISTS (SELECT 1 {live} AND a.status IN ('in_progress', 'blocked')) THEN 'in_progress' "
        f" WHEN EXISTS (SELECT 1 {live}) AND NOT EXISTS (SELECT 1 {live} AND a.status <> 'done') THEN 'done' "
        f" WHEN EXISTS (SELECT 1 {live} AND a.status = 'done') THEN 'in_progress' "
        " ELSE 'todo' END"
    ))
    with op.batch_alter_table("tasks") as batch:
        batch.drop_column("goal")
        batch.drop_column("start_date")
        batch.drop_column("end_date")
        batch.create_foreign_key("fk_tasks_created_by_agent", "agents", ["created_by_agent_id"], ["id"], ondelete="SET NULL")
        batch.create_foreign_key("fk_tasks_owner_agent", "agents", ["owner_agent_id"], ["id"], ondelete="SET NULL")
        batch.create_index("ix_tasks_workspace", ["workspace"])

    # --- activities (ex plan steps)
    with op.batch_alter_table("activities") as batch:
        batch.alter_column("project_id", new_column_name="task_id", existing_type=sa.Integer, existing_nullable=False)

    # --- agents
    if postgres:
        op.execute("ALTER TABLE agents DROP CONSTRAINT IF EXISTS agents_project_id_fkey")
    with op.batch_alter_table("agents") as batch:
        batch.alter_column("project_id", new_column_name="task_id", existing_type=sa.Integer, existing_nullable=True)
        batch.alter_column("current_task_id", new_column_name="current_activity_id", existing_type=sa.Integer,
                           existing_nullable=True)
        batch.alter_column("last_seen_plan_version", new_column_name="last_seen_version", existing_type=sa.Integer,
                           existing_nullable=False)
        batch.add_column(sa.Column("workspace", sa.String(255), nullable=True))
    if postgres:
        op.create_foreign_key("fk_agents_task", "agents", "tasks", ["task_id"], ["id"], ondelete="SET NULL")

    # --- events and messages: step reference first, then the project one
    for table in ("agent_events", "messages"):
        with op.batch_alter_table(table) as batch:
            batch.alter_column("task_id", new_column_name="activity_id", existing_type=sa.Integer, existing_nullable=True)
        with op.batch_alter_table(table) as batch:
            batch.alter_column("project_id", new_column_name="task_id", existing_type=sa.Integer,
                               existing_nullable=False, nullable=(table == "agent_events"))


def downgrade() -> None:
    raise NotImplementedError("The board migration cannot be reverted")
