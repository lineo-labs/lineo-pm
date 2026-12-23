"""The 0001 migration converts a pre-Alembic (scenario based) database."""

import sqlalchemy as sa
from alembic import command
from alembic.config import Config

from src.db.database import BACKEND_DIR

LEGACY_SCHEMA = """
CREATE TABLE projects (id INTEGER PRIMARY KEY, name VARCHAR(255) NOT NULL, description TEXT,
    start_date DATE NOT NULL, end_date DATE NOT NULL);
CREATE TABLE milestones (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id),
    title VARCHAR(255) NOT NULL, description TEXT, target_date DATE NOT NULL);
CREATE TABLE scenarios (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id),
    name VARCHAR(255) NOT NULL, description TEXT, created_at DATETIME NOT NULL, is_baseline BOOLEAN NOT NULL);
CREATE TABLE tasks (id INTEGER PRIMARY KEY, title VARCHAR(255) NOT NULL, description TEXT,
    status VARCHAR(32) NOT NULL, start_date DATE NOT NULL, end_date DATE NOT NULL, order_index INTEGER NOT NULL,
    dependencies JSON NOT NULL, scenario_id INTEGER NOT NULL REFERENCES scenarios(id),
    actual_start DATE, actual_end DATE, adjusted_start DATE, adjusted_end DATE);
CREATE TABLE relations (id INTEGER PRIMARY KEY, origin INTEGER NOT NULL REFERENCES tasks(id),
    target INTEGER NOT NULL REFERENCES tasks(id), relation VARCHAR(16) NOT NULL);
CREATE TABLE updates (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id),
    task_id INTEGER REFERENCES tasks(id), text TEXT NOT NULL, created_at DATETIME NOT NULL);
INSERT INTO projects VALUES (1, 'p', NULL, '2026-01-01', '2026-02-01');
INSERT INTO scenarios VALUES (10, 1, 'what-if', NULL, '2026-01-01', 0);
INSERT INTO scenarios VALUES (11, 1, 'baseline', NULL, '2026-01-01', 1);
INSERT INTO tasks VALUES (100, 'from what-if', NULL, 'todo', '2026-01-01', '2026-01-02', 1, '[]', 10,
    NULL, NULL, NULL, NULL);
INSERT INTO tasks VALUES (101, 'kept', NULL, 'done', '2026-01-01', '2026-01-02', 1, '[]', 11,
    '2026-01-01', '2026-01-02', NULL, NULL);
INSERT INTO relations VALUES (1, 100, 101, 'FS');
INSERT INTO updates VALUES (1, 1, 101, 'hello', '2026-01-01');
"""


def test_legacy_database_is_converted(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path}/legacy.db"
    engine = sa.create_engine(url)
    with engine.begin() as connection:
        for statement in LEGACY_SCHEMA.split(";"):
            if statement.strip():
                connection.exec_driver_sql(statement)

    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        command.upgrade(config, "head")

    tables = set(sa.inspect(engine).get_table_names())
    assert {"tasks", "activities", "agents", "agent_events", "messages"} <= tables
    assert not {"scenarios", "relations", "updates", "projects", "milestones"} & tables
    with engine.connect() as connection:
        rows = connection.execute(sa.text(
            "SELECT id, task_id, title, status, changed_at_version FROM activities")).fetchall()
        assert [tuple(r) for r in rows] == [(101, 1, "kept", "done", 1)]
        task = connection.execute(sa.text("SELECT title, version, status FROM tasks")).one()
        assert tuple(task) == ("p", 1, "done")
