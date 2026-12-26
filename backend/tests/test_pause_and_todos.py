"""Pausing a task, agents' to-do lists and working memory."""

import pytest
from mcp import Client

from src.mcp_server import mcp, server
from tests.helpers import context_of, hook, join, text

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


async def test_pause_is_released_through_wait_for_human(client, plan, monkeypatch):
    monkeypatch.setattr(server, "WAIT_SLICE_SECONDS", 0)
    task, _ = plan
    hook(client, "SessionStart")
    join(client, task["id"])
    client.post(f"/api/tasks/{task['id']}/pause")
    async with Client(mcp) as session:
        assert "Still waiting" in text(await session.call_tool("wait_for_human", {"agent_key": "sess"}))
        client.post(f"/api/tasks/{task['id']}/resume")
        assert "You can continue" in text(await session.call_tool("wait_for_human", {"agent_key": "sess"}))


def test_todo_list_is_captured_from_todowrite(client, plan):
    task, _ = plan
    hook(client, "SessionStart")
    join(client, task["id"])
    hook(client, "SubagentStart", agent_id="s1", agent_type="Explore")
    todos = [
        {"content": "Read the router", "status": "completed", "activeForm": "Reading the router"},
        {"content": "Write the query", "status": "in_progress", "activeForm": "Writing the query"},
        {"content": "Add tests", "status": "pending", "activeForm": "Adding tests"},
    ]
    for _ in range(2):
        hook(client, "PostToolUse", agent_id="s1", agent_type="Explore", tool_name="TodoWrite",
             tool_input={"todos": todos})
    sub = next(x for x in client.get("/api/agents").json() if x["key"] == "sess:s1")
    assert [t["status"] for t in sub["todos"]] == ["completed", "in_progress", "pending"]
    assert sub["todos"][1]["active_form"] == "Writing the query"
    events = client.get(f"/api/tasks/{task['id']}/events").json()
    assert sum(e["type"] == "todos" for e in events) == 1


async def test_working_memory_survives_compaction(client, plan):
    task, (a, b, c) = plan
    hook(client, "SessionStart")
    join(client, task["id"])
    async with Client(mcp) as session:
        await session.call_tool("claim_activity", {"agent_key": "sess", "activity_id": a["id"]})
        await session.call_tool("log_progress", {"agent_key": "sess", "note": "router done, query next"})
        await session.call_tool("complete_activity", {"agent_key": "sess", "activity_id": a["id"], "result": "a shipped"})
        claimed = text(await session.call_tool("claim_activity", {"agent_key": "sess", "activity_id": b["id"]}))
        assert "Previous activities:" in claimed and "a shipped" in claimed
        await session.call_tool("log_progress", {"agent_key": "sess", "note": "half of b, mind the migration"})
        status = text(await session.call_tool("my_status", {"agent_key": "sess"}))
        assert "Working on:" in status and "mind the migration" in status

    compacted = context_of(hook(client, "SessionStart", source="compact"))
    assert "YOUR STATUS" in compacted and "mind the migration" in compacted
