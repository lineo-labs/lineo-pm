"""Test fixtures: an isolated SQLite database migrated with Alembic."""

import os
import tempfile

_db_dir = tempfile.mkdtemp(prefix="lineo-tests-")
os.environ["DATABASE_URL"] = f"sqlite:///{_db_dir}/lineo.db"
os.environ["LINEO_TOKEN"] = ""

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from src.db.database import SessionLocal, engine, init_db  # noqa: E402
from src.db.models import Base  # noqa: E402

init_db()


@pytest.fixture(autouse=True)
def _clean_tables():
    yield
    with engine.begin() as connection:
        for table in reversed(Base.metadata.sorted_tables):
            connection.execute(table.delete())


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture(scope="session")
def client():
    from backend_main import app

    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def plan(client):
    """A human-written task with activities a, b, c; returns (task, activities)."""
    task = client.post("/api/tasks", json={"title": "demo", "description": "ship it", "workspace": "repo"}).json()
    activities = [
        client.post(f"/api/tasks/{task['id']}/activities", json={"title": title}).json()
        for title in ("a", "b", "c")
    ]
    return task, activities
