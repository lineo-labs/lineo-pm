"""Duplicates, merging, resuming from another session, digest."""

from datetime import datetime, timedelta

import pytest
from mcp import Client

from src.db.database import SessionLocal
from src.db.models import Agent
from src.mcp_server import mcp
from src.services import plan_service as ps
from tests.helpers import text

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


def key_of(answer: str) -> str:
    return answer.split("agent_key: ")[1].split()[0]


async def test_start_task_suggests_similar_open_task(client):
    client.post("/api/tasks", json={"title": "Fix the login page", "workspace": "repo"})
    async with Client(mcp) as session:
        key = key_of(text(await session.call_tool("register_agent", {"workspace": "repo"})))
        out = text(await session.call_tool("start_task", {"agent_key": key, "title": "fix login page"}))
        assert out.startswith("Not created") and "Fix the login page" in out
        forced = text(await session.call_tool("start_task", {"agent_key": key, "title": "fix login page", "force": True}))
        assert forced.startswith("Task started")
        other = text(await session.call_tool("start_task", {"agent_key": key, "title": "Write release notes", "force": False}))
        assert other.startswith("Task started")
    assert len(client.get("/api/tasks").json()) == 3


async def test_start_task_finds_the_same_work_under_another_title(client):
    done = client.post("/api/tasks", json={
        "title": "Time tracking for tasks", "workspace": "repo",
        "description": "Working time per task and per agent, shown on the board cards.",
        "activities": [{"title": "Backend: timing from event timestamps"}]}).json()
    client.post("/api/tasks", json={"title": "Session id chip on board cards", "workspace": "repo",
                                    "description": "Show the client session on cards."})
    async with Client(mcp) as session:
        key = key_of(text(await session.call_tool("register_agent", {"workspace": "repo"})))
        # few title words in common: the description and activities of the existing task decide
        out = text(await session.call_tool("start_task", {
            "agent_key": key, "title": "Track time spent by agents",
            "description": "Measure working time per agent from event timestamps."}))
        assert out.startswith("Not created") and f"#{done['id']} Time tracking" in out
        assert "Session id chip" not in out
        # words that only appear in a task's body are not enough on their own
        out = text(await session.call_tool("start_task", {"agent_key": key, "title": "Event timestamps"}))
        assert out.startswith("Task started")


def test_similarity_keywords_and_weights():
    assert ps._keywords("Fix the tracking of activities on cards") == {"track", "activity", "card"}
    rarity = {}
    assert ps._content_similarity({"session", "card"}, {"session", "card"}, set(), rarity) == 1.0
    assert ps._content_similarity({"session", "card"}, set(), {"session", "card"}, rarity) < ps.SIMILARITY_THRESHOLD
    assert ps._content_similarity({"session", "card"}, {"session"}, set(), rarity) == 0.0  # one shared word


def test_merge_moves_everything(client, plan):
    task, (a, b, c) = plan
    dup = client.post("/api/tasks", json={"title": "the demo", "workspace": "repo",
                                         "activities": [{"title": "d"}]}).json()
    client.post(f"/api/tasks/{dup['id']}/messages", json={"body": "hello"})
    similar = client.get(f"/api/tasks/{dup['id']}/similar").json()
    assert [t["id"] for t in similar] == [task["id"]]
    merged = client.post(f"/api/tasks/{dup['id']}/merge", json={"into_task_id": task["id"]})
    assert merged.status_code == 200
    assert [x["title"] for x in client.get(f"/api/tasks/{task['id']}/activities").json()] == ["a", "b", "c", "d"]
    assert any(m["body"] == "hello" for m in client.get(f"/api/tasks/{task['id']}/messages").json())
    assert client.get(f"/api/tasks/{dup['id']}").status_code == 404
    assert client.post(f"/api/tasks/{task['id']}/merge", json={"into_task_id": task["id"]}).status_code == 400


async def test_resume_from_another_session(client, plan):
    task, (a, b, c) = plan
    async with Client(mcp) as session:
        old = key_of(text(await session.call_tool("register_agent", {"name": "morning", "workspace": "repo"})))
        await session.call_tool("join_task", {"agent_key": old, "task_id": task["id"]})
        await session.call_tool("claim_activity", {"agent_key": old, "activity_id": a["id"]})
        await session.call_tool("complete_activity", {"agent_key": old, "activity_id": a["id"], "result": "a ok"})
        await session.call_tool("claim_activity", {"agent_key": old, "activity_id": b["id"]})
        await session.call_tool("log_progress", {"agent_key": old, "note": "b half done, tests next"})

    # the morning session ends; a new session resumes the task later
    db = SessionLocal()
    agent = db.query(Agent).filter(Agent.key == old).one()
    agent.status = "idle"
    agent.last_seen = datetime.utcnow() - timedelta(hours=1)
    db.commit()
    db.close()

    async with Client(mcp) as session:
        new = key_of(text(await session.call_tool("register_agent", {"name": "afternoon", "workspace": "repo"})))
        resumed = text(await session.call_tool("join_task", {"agent_key": new, "task_id": task["id"]}))
        assert "RESUMING THE TASK" in resumed and "You take over" in resumed
        assert "b half done, tests next" in resumed and "a ok" in resumed
        status = text(await session.call_tool("my_status", {"agent_key": new}))
        assert "Working on:" in status and "#%d b" % b["id"] in status
    acts = {x["title"]: x for x in client.get(f"/api/tasks/{task['id']}/activities").json()}
    afternoon = next(x for x in client.get("/api/agents").json() if x["key"] == new)
    assert acts["b"]["assignee_agent_id"] == afternoon["id"]


async def test_active_agents_keep_their_activities(client, plan):
    task, (a, *_rest) = plan
    async with Client(mcp) as session:
        one = key_of(text(await session.call_tool("register_agent", {"workspace": "repo"})))
        two = key_of(text(await session.call_tool("register_agent", {"workspace": "repo"})))
        await session.call_tool("join_task", {"agent_key": one, "task_id": task["id"]})
        await session.call_tool("claim_activity", {"agent_key": one, "activity_id": a["id"]})
        await session.call_tool("join_task", {"agent_key": two, "task_id": task["id"]})
    first = next(x for x in client.get("/api/agents").json() if x["key"] == one)
    assert client.get(f"/api/tasks/{task['id']}/activities/{a['id']}").json()["assignee_agent_id"] == first["id"]


def test_digest(client, plan, db):
    task, (a, *_rest) = plan
    agent = ps.upsert_agent(db, "s1", "claude", workspace="repo")
    ps.join_task(db, agent, task["id"])
    ps.claim_activity(db, agent, a["id"])
    ps.complete_activity(db, agent, a["id"], "a shipped")
    ps.finish_task(db, agent, "all done", force=True)
    data = client.get("/api/digest?days=1").json()
    item = next(t for t in data["other_tasks"] if t["id"] == task["id"])
    assert item["status"] == "done" and item["summary"] == "all done" and "claude" in item["agents"]
    assert data["totals"]["tasks_finished"] == 1
    md = client.get("/api/digest.md?days=7&workspace=repo").text
    assert "# What changed the last 7 days — repo" in md and "## Other work" in md
    assert f"- ✓ #{task['id']} demo — all done" in md
    assert client.get("/api/digest?days=1&workspace=other").json()["other_tasks"] == []
