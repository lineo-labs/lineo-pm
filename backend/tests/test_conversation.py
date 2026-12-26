"""Session conversation filed under tasks and activities, and read back with open_item."""

from datetime import datetime

import pytest
from mcp import Client

from src.mcp_server import mcp
from tests.helpers import hook, text

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


def said(client, words, ts=None, kind="text", uuid=None):
    entry = {"kind": kind, "text": words}
    if ts:
        entry["ts"] = ts.isoformat() + "Z"
    if uuid:
        entry["uuid"] = uuid
    hook(client, "PostToolUse", tool_name="Bash", tool_input={"command": "ls"}, transcript=[entry])


async def test_conversation_follows_tasks_and_activities(client):
    hook(client, "SessionStart", source="startup")
    hook(client, "UserPromptSubmit", prompt="Add an export button")
    said(client, "I'll look at the toolbar first.", uuid="m-1")
    async with Client(mcp) as session:
        async def call(tool, **args):
            return text(await session.call_tool(tool, {"agent_key": "sess", **args}))

        started = await call("start_task", title="Export button",
                             activities=[{"title": "backend"}, {"title": "ui"}])
        task_id = int(started.split("TASK #")[1].split()[0])
        backend, ui = (int(started.split(f"#")[i].split()[0]) for i in (2, 3))
        written_during_backend = datetime.utcnow()
        said(client, "Export endpoint added.")
        said(client, "Reasoning about the CSV format.", kind="thinking")
        await call("complete_activity", activity_id=backend, result="endpoint")
        await call("claim_activity", activity_id=ui)
        # a late batch (as a subagent's at its stop) is filed under the activity of the moment it was written
        said(client, "Remember the CSV header.", ts=written_during_backend)
        said(client, "Button wired.")
        await call("finish_task", summary="export done")

        # the next request leads to another task: it moves there, the finished one keeps its conversation
        hook(client, "UserPromptSubmit", prompt="Now add an import button")
        await call("start_task", title="Import button", force=True)

        whole = await call("open_item", conversation=True, ref=f"t{task_id}")
        assert whole.index("human: Add an export button") < whole.index("I'll look at the toolbar")
        assert whole.index(f"── #{backend} backend ──") < whole.index("Remember the CSV header") \
            < whole.index(f"── #{ui} ui ──") < whole.index("Button wired")
        assert "Reasoning about the CSV" not in whole and "import button" not in whole
        assert "(thinking): Reasoning about the CSV" in await call("open_item", conversation=True, ref=f"t{task_id}", thinking=True)

        one = await call("open_item", conversation=True, ref=f"a{backend}")
        assert "Export endpoint added" in one and "Remember the CSV header" in one and "Button wired" not in one
        assert "human: Now add an import button" in await call("open_item", conversation=True)

    events = client.get(f"/api/tasks/{task_id}/conversation").json()
    assert [e["type"] for e in events][:2] == ["prompt", "said"] and events[1]["payload"]["uuid"] == "m-1"
    assert "Button wired" in client.get(f"/api/tasks/{task_id}/conversation.md?activity_id={ui}").text


async def test_conversation_of_a_task_without_one(client, plan):
    task, _ = plan
    hook(client, "SessionStart", source="startup")
    async with Client(mcp) as session:
        out = text(await session.call_tool("open_item", {"agent_key": "sess", "ref": f"t{task['id']}", "conversation": True}))
        assert out.split("\n\n")[-1] == f"No conversation recorded for task #{task['id']} demo."
        lost = await session.call_tool("open_item", {"agent_key": "sess"})
        assert lost.is_error and "not on a task" in text(lost)


def test_automatic_notices_are_not_the_humans_words(client, plan):
    from tests.helpers import hook, join

    task, _ = plan
    hook(client, "SessionStart", source="startup")
    join(client, task["id"])
    hook(client, "UserPromptSubmit", prompt="fix the form")
    hook(client, "UserPromptSubmit", prompt="<task-notification>\n<status>completed</status>\n</task-notification>")
    said = client.get(f"/api/tasks/{task['id']}/conversation").json()
    assert [e["payload"]["prompt"] for e in said if e["type"] == "prompt"] == ["fix the form"]


def test_a_card_says_what_is_blocked(client, plan):
    task, activities = plan
    client.put(f"/api/tasks/{task['id']}/activities/{activities[1]['id']}", json={"status": "blocked"})
    card = client.get(f"/api/tasks/{task['id']}").json()
    assert (card["blocked_activity_id"], card["blocked_activity"]) == (activities[1]["id"], activities[1]["title"])
