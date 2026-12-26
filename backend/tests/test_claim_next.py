"""Completing an activity claims the next one, without ever passing off work nobody did as done."""

import pytest
from mcp import Client

from src.mcp_server.server import mcp

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


def text(result) -> str:
    return "\n".join(c.text for c in result.content)


def hook(client, event, session="me", **payload):
    return client.post(f"/api/agent-hooks/claude/{event}", json={
        "hook_event_name": event, "session_id": session, "workspace": "repo", **payload}).json()


def status(client, task, activity) -> str:
    return next(a["status"] for a in client.get(f"/api/tasks/{task['id']}/activities").json() if a["id"] == activity["id"])


async def test_the_next_activity_is_claimed_and_not_closed_without_work(client, plan):
    task, (a, b, c) = plan
    async with Client(mcp) as session:
        async def call(tool, key="me", **args):
            return text(await session.call_tool(tool, {"agent_key": key, **args}))

        hook(client, "SessionStart", source="startup")
        await call("join_task", task_id=task["id"])
        await call("claim_activity", activity_id=a["id"])
        done = await call("complete_activity", activity_id=a["id"], result="ok")
        assert f"Now on (claimed for you):\n#{b['id']} b" in done and status(client, task, b) == "in_progress"
        hook(client, "PostToolUse", tool_name="Read", tool_input={"file_path": "x"})  # b is being worked on
        await call("complete_activity", activity_id=b["id"], result="ok")
        assert status(client, task, c) == "in_progress"

        # c was only claimed: the task is not over, and stopping asks for it as open work
        assert f"#{c['id']} c" in await call("finish_task", summary="x")
        reason = hook(client, "Stop")["reason"]
        assert "still has open activities" in reason and "still own" not in reason
        hook(client, "PostToolUse", tool_name="Read", tool_input={"file_path": "x"})
        assert "still own" in hook(client, "Stop")["reason"]
        assert "finished" in await call("finish_task", summary="x")
        assert status(client, task, c) == "done"


async def test_when_the_next_one_is_not_claimed(client, plan):
    task, (a, b, c) = plan
    async with Client(mcp) as session:
        async def call(tool, key="me", **args):
            return text(await session.call_tool(tool, {"agent_key": key, **args}))

        hook(client, "SessionStart", source="startup")
        await call("join_task", task_id=task["id"])
        hook(client, "SubagentStart", agent_id="sub", agent_type="Explore")
        await call("claim_activity", "me:sub", activity_id=a["id"])
        assert "Next free activity" in await call("complete_activity", "me:sub", activity_id=a["id"], result="ok")
        assert status(client, task, b) == "todo"  # a subagent does what it was given
        await call("claim_activity", activity_id=b["id"])
        await call("complete_activity", activity_id=b["id"], result="ok", claim_next=False)
        assert status(client, task, c) == "todo"
