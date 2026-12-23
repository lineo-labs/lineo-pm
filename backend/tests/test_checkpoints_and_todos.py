import pytest
from mcp import Client

from src.mcp_server import mcp, server
from tests.helpers import context_of, hook, join, text

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


def set_checkpoint(client, task, activity):
    r = client.put(f"/api/tasks/{task['id']}/activities/{activity['id']}", json={"checkpoint": True})
    assert r.json()["checkpoint"] is True


async def test_checkpoint_holds_agent_until_approved(client, plan, monkeypatch):
    monkeypatch.setattr(server, "WAIT_SLICE_SECONDS", 0)
    task, (a, b, c) = plan
    tid = task["id"]
    set_checkpoint(client, task, b)
    hook(client, "SessionStart")
    join(client, tid)

    async with Client(mcp) as session:
        held = text(await session.call_tool("claim_activity", {"agent_key": "sess", "activity_id": b["id"]}))
        assert "CHECKPOINT" in held and "wait_for_human" in held
        act = client.get(f"/api/tasks/{tid}/activities/{b['id']}").json()
        assert act["approval_status"] == "pending" and act["assignee_agent_id"] is None

        assert hook(client, "PreToolUse", tool_name="Edit")["hookSpecificOutput"]["permissionDecision"] == "deny"
        assert hook(client, "Stop", stop_hook_active=True)["decision"] == "block"

        waiting = text(await session.call_tool("wait_for_human", {"agent_key": "sess", "activity_id": b["id"]}))
        assert "Still waiting" in waiting
        approved = client.post(f"/api/tasks/{tid}/activities/{b['id']}/approve").json()
        assert approved["status"] == "in_progress"
        done = text(await session.call_tool("wait_for_human", {"agent_key": "sess", "activity_id": b["id"]}))
        assert done.startswith("APPROVED")
        assert hook(client, "PreToolUse", tool_name="Edit") == {}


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


async def test_rejection_returns_note_and_reclaim_asks_again(client, plan):
    task, (a, b, c) = plan
    tid = task["id"]
    set_checkpoint(client, task, a)
    hook(client, "SessionStart")
    join(client, tid)
    async with Client(mcp) as session:
        await session.call_tool("claim_activity", {"agent_key": "sess", "activity_id": a["id"]})
        client.post(f"/api/tasks/{tid}/activities/{a['id']}/reject", json={"note": "split it in two first"})
        out = text(await session.call_tool("wait_for_human", {"agent_key": "sess", "activity_id": a["id"]}))
        assert out.startswith("REJECTED") and "split it in two first" in out
        again = text(await session.call_tool("claim_activity", {"agent_key": "sess", "activity_id": a["id"]}))
        assert "CHECKPOINT" in again


async def test_removing_checkpoint_lifts_the_hold(client, plan):
    task, (a, b, c) = plan
    tid = task["id"]
    set_checkpoint(client, task, a)
    hook(client, "SessionStart")
    join(client, tid)
    async with Client(mcp) as session:
        await session.call_tool("claim_activity", {"agent_key": "sess", "activity_id": a["id"]})
        client.put(f"/api/tasks/{tid}/activities/{a['id']}", json={"checkpoint": False})
        out = text(await session.call_tool("wait_for_human", {"agent_key": "sess", "activity_id": a["id"]}))
        assert "removed the checkpoint" in out
        claimed = text(await session.call_tool("claim_activity", {"agent_key": "sess", "activity_id": a["id"]}))
        assert claimed.startswith("Claimed")


def test_approving_an_activity_that_is_not_waiting_fails(client, plan):
    task, (a, *_rest) = plan
    assert client.post(f"/api/tasks/{task['id']}/activities/{a['id']}/approve").status_code == 400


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
