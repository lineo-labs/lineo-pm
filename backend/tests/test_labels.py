"""Automatic labels, branch filter, reopening finished tasks, Stop for agents waiting on the human."""

import pytest
from mcp import Client

from src.mcp_server import mcp
from src.services import plan_service as ps
from tests.helpers import hook, join, text

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


def labels_of(client, task_id):
    card = next(t for t in client.get("/api/tasks").json() if t["id"] == task_id)
    return {(label["key"], label["value"]) for label in card["labels"]}


def test_hooks_label_the_task_with_branch_model_and_client(client, plan):
    task, _ = plan
    hook(client, "SessionStart", branch="feature/login", model="claude-opus-5-5")
    join(client, task["id"])
    assert labels_of(client, task["id"]) >= {("branch", "feature/login"), ("model", "claude-opus-5-5"),
                                              ("client", "claude")}
    # switching branch mid-task adds the new one; subagents inherit the branch
    hook(client, "PostToolUse", tool_name="Bash", branch="feature/login-2")
    hook(client, "SubagentStart", agent_id="s1", agent_type="Explore", model={"id": "claude-haiku-4-5"})
    labels = labels_of(client, task["id"])
    assert ("branch", "feature/login-2") in labels and ("model", "claude-haiku-4-5") in labels
    assert ("branch", "feature/login") in labels
    # the session id is kept: the subagent counts under its master's session
    assert ("session", "sess") in labels and not any(k == "session" and ":" in v for k, v in labels)


def test_board_filter_by_branch(client):
    a = client.post("/api/tasks", json={"title": "a", "workspace": "repo"}).json()
    b = client.post("/api/tasks", json={"title": "b", "workspace": "repo"}).json()
    hook(client, "SessionStart", session_id="s-a", branch="main")
    join(client, a["id"], key="s-a")
    hook(client, "SessionStart", session_id="s-b", branch="dev")
    join(client, b["id"], key="s-b")
    assert [t["id"] for t in client.get("/api/tasks?label=branch:main").json()] == [a["id"]]
    both = client.get("/api/tasks?label=branch:main&label=branch:dev").json()
    assert {t["id"] for t in both} == {a["id"], b["id"]}
    assert client.get("/api/tasks?label=branch:main&label=client:opencode").json() == []
    values = {v["value"]: v["count"] for v in client.get("/api/labels/branch?workspace=repo").json()}
    assert values == {"main": 1, "dev": 1}


def test_parse_label():
    assert ps.parse_label("Branch: main ") == ("branch", "main")
    assert ps.parse_label("docs") == ("topic", "docs")
    assert ps.parse_label("  ") is None


async def test_agent_reopens_finished_task_instead_of_duplicating(client, plan):
    task, (a, *_rest) = plan
    async with Client(mcp) as session:
        key = (text(await session.call_tool("register_agent", {"workspace": "repo"}))).split("agent_key: ")[1].split()[0]
        await session.call_tool("join_task", {"agent_key": key, "task_id": task["id"]})
        await session.call_tool("finish_task", {"agent_key": key, "summary": "first round done", "force": True})

        suggestion = text(await session.call_tool("start_task", {"agent_key": key, "title": "Demo"}))
        assert suggestion.startswith("Not created") and "finished, join_task reopens" in suggestion

        resumed = text(await session.call_tool("join_task", {"agent_key": key, "task_id": task["id"]}))
        assert "in_progress" in resumed and "first round done" in resumed
    assert client.get(f"/api/tasks/{task['id']}").json()["status"] == "in_progress"
    events = client.get(f"/api/tasks/{task['id']}/events").json()
    assert any(e["type"] == "task_reopened" for e in events)


async def test_stopped_task_stays_closed_for_agents(client, plan):
    task, _ = plan
    client.post(f"/api/tasks/{task['id']}/cancel")
    async with Client(mcp) as session:
        key = (text(await session.call_tool("register_agent", {"workspace": "repo"}))).split("agent_key: ")[1].split()[0]
        refused = await session.call_tool("join_task", {"agent_key": key, "task_id": task["id"]})
        assert refused.is_error and "only the human" in text(refused)


def test_stop_lets_an_agent_wait_for_the_human(client, plan, db):
    task, (a, *_rest) = plan
    hook(client, "SessionStart")
    join(client, task["id"])
    agent = ps.require_agent(db, "sess")
    ps.claim_activity(db, agent, a["id"])
    ps.edit_activity(db, ps.get_activity(db, a["id"]), {"status": "blocked"}, agent=agent)
    assert hook(client, "Stop", stop_hook_active=False) == {}
    ps.edit_activity(db, ps.get_activity(db, a["id"]), {"status": "todo"})


def test_stop_after_messaging_the_human_is_allowed(client, plan, db):
    task, _ = plan
    hook(client, "SessionStart")
    join(client, task["id"])
    hook(client, "UserPromptSubmit", prompt="do it")
    assert hook(client, "Stop", stop_hook_active=False)["decision"] == "block"
    agent = ps.require_agent(db, "sess")
    ps.send_message(db, task["id"], "waiting for your choice", sender=agent)
    assert hook(client, "Stop", stop_hook_active=False) == {}


async def test_list_tasks_filters_status_dates_session_and_branch(client, db):
    from datetime import datetime

    from src.db.models import Task

    old = client.post("/api/tasks", json={"title": "old fix", "workspace": "repo"}).json()
    new = client.post("/api/tasks", json={"title": "new feature", "workspace": "repo"}).json()
    hook(client, "SessionStart", session_id="s-old", branch="main")
    join(client, old["id"], key="s-old")
    hook(client, "SessionStart", session_id="s-new", branch="dev")
    join(client, new["id"], key="s-new")
    client.post(f"/api/tasks/{old['id']}/cancel")
    db.get(Task, old["id"]).updated_at = datetime(2026, 1, 10, 12)
    db.get(Task, old["id"]).summary = "dropped the old fix"
    db.commit()

    async with Client(mcp) as session:
        key = (text(await session.call_tool("register_agent", {"workspace": "repo"}))).split("agent_key: ")[1].split()[0]

        async def board(**args):
            return text(await session.call_tool("search", {"agent_key": key, "kind": "tasks", **args}))

        default = await board()
        assert "open tasks" in default and "new feature" in default and "old fix" not in default
        finished = await board(status="finished")
        assert "old fix — cancelled" in finished and "dropped the old fix" in finished
        assert "updated 2026-01-10 12:00" in finished and "new feature" not in finished
        assert "old fix" in await board(status="all") and "new feature" in await board(status="all")
        assert "old fix" in await board(status="todo,cancelled")

        assert "old fix" in await board(status="all", since="2026-01-10", until="2026-01-10")
        day_before = await board(status="all", until="2026-01-09")
        assert day_before.startswith("BOARD: no tasks") and "updated before 2026-01-10" in day_before
        recent = await board(status="all", since="2026-02-01")
        assert "new feature" in recent and "old fix" not in recent

        assert "old fix" not in await board(status="all", branch="dev")
        only_old = await board(status="all", session="s-old")
        assert "old fix" in only_old and "new feature" not in only_old
        assert "BOARD: no" in await board(status="all", workspace="elsewhere")
        assert "old fix" in await board(status="all", workspace="*")

        bad = await session.call_tool("search", {"agent_key": key, "kind": "tasks", "status": "closed"})
        assert bad.is_error and "Invalid status" in text(bad)
        bad = await session.call_tool("search", {"agent_key": key, "kind": "tasks", "since": "yesterday"})
        assert bad.is_error and "Invalid date" in text(bad)


def test_parse_statuses_and_days():
    assert ps.parse_statuses(None) == ps.OPEN_TASK_STATUSES
    assert ps.parse_statuses("finished") == ("done", "cancelled")
    assert ps.parse_statuses("Done, todo") == ("done", "todo")
    assert set(ps.parse_statuses("all")) == {"todo", "in_progress", "paused", "done", "cancelled"}
    assert ps.parse_day("2026-12-23", end=True).day == 24
    assert ps.parse_day("2026-12-23T10:00", end=True).hour == 10
    assert ps.parse_day("2026-12-23T10:00+02:00").hour == 8
