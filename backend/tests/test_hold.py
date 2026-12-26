"""A hold set by the human can't be worked around with Lineo's own tools."""

import pytest
from mcp import Client

from src.mcp_server.server import mcp

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


async def test_an_agent_cannot_leave_or_finish_a_paused_task(client, plan):
    task, (a, b, _) = plan
    other = client.post("/api/tasks", json={"title": "Something else", "workspace": "repo"}).json()
    async with Client(mcp) as session:
        async def call(tool, **args):
            result = await session.call_tool(tool, {"agent_key": "me", **args})
            return result.is_error, "\n".join(c.text for c in result.content)

        def status(id=task["id"]):
            return client.get(f"/api/tasks/{id}").json()["status"]

        client.post("/api/agent-hooks/claude/SessionStart", json={"session_id": "me", "workspace": "repo"})
        await call("join_task", task_id=task["id"])
        await call("claim_activity", activity_id=a["id"])
        client.post(f"/api/tasks/{task['id']}/pause")
        for tool, args in (("finish_task", {"summary": "x", "force": True}), ("claim_activity", {}),
                           ("start_task", {"title": "A way out", "force": True}),
                           ("join_task", {"task_id": other["id"]})):
            refused, text = await call(tool, **args)
            assert refused and "PAUSED" in text, tool
        assert status() == "paused" and status(other["id"]) == "todo"
        assert not any(t["title"] == "A way out" for t in client.get("/api/tasks").json())
        for tool, args in (("my_status", {}), ("log_progress", {"note": "n"}), ("send_message", {"body": "waiting"}),
                           ("join_task", {"task_id": task["id"]})):
            assert not (await call(tool, **args))[0], tool
        assert status() == "paused"

        client.post(f"/api/tasks/{task['id']}/resume")
        assert not (await call("claim_activity", activity_id=b["id"]))[0]

        # stopped: it can't be turned into done, but the agent may go on to other work
        client.post(f"/api/tasks/{task['id']}/cancel")
        assert (await call("finish_task", summary="x", force=True))[0] and status() == "cancelled"
        assert not (await call("start_task", title="New work", force=True))[0]
