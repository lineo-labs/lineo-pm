import pytest
from mcp import Client

from src.mcp_server import mcp
from tests.helpers import text

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


def key_of(answer: str) -> str:
    return answer.split("agent_key: ")[1].split()[0]


async def test_agent_creates_its_own_task(client):
    async with Client(mcp) as session:
        key = key_of(text(await session.call_tool("register_agent", {"name": "master", "workspace": "repo"})))
        started = text(await session.call_tool("start_task", {
            "agent_key": key, "title": "Fix login", "description": "users can't log in",
            "activities": [{"title": "reproduce"}, {"title": "fix"}]}))
        assert "Task started" in started and "reproduce" in started
        assert "(claimed for you)" in started
    card = client.get("/api/tasks").json()[0]
    assert card["title"] == "Fix login" and card["created_by"] == "agent" and card["status"] == "in_progress"
    assert card["workspace"] == "repo" and card["activities_total"] == 2
    assert card["current_activity"] == "reproduce"


async def test_agent_workflow_over_mcp(client, plan):
    task, (a, b, c) = plan
    async with Client(mcp) as session:
        tools = {t.name for t in (await session.list_tools()).tools}
        assert {"start_task", "join_task", "claim_activity", "complete_activity", "add_activities",
                "wait_for_human", "finish_task"} <= tools

        key = key_of(text(await session.call_tool("register_agent", {"name": "master", "workspace": "repo"})))
        board = text(await session.call_tool("search", {"agent_key": key, "kind": "tasks"}))
        assert f"#{task['id']} demo" in board

        no_task = await session.call_tool("claim_activity", {"agent_key": key})
        assert no_task.is_error and "start_task" in text(no_task)

        await session.call_tool("join_task", {"agent_key": key, "task_id": task["id"]})
        sub_key = key_of(text(await session.call_tool(
            "register_agent", {"name": "worker", "parent_agent_key": key})))

        # without an id: the first free one
        assert f"#{a['id']} a" in text(await session.call_tool("claim_activity", {"agent_key": sub_key}))
        clash = await session.call_tool("claim_activity", {"agent_key": key, "activity_id": a["id"]})
        assert clash.is_error and "already claimed by worker" in text(clash)

        client.post(f"/api/tasks/{task['id']}/activities", json={"title": "e", "after_activity_id": a["id"]})
        done = text(await session.call_tool("complete_activity",
                                            {"agent_key": sub_key, "activity_id": a["id"], "result": "a is done"}))
        assert "Next free activity:" in done and "e — todo" in done and "+ added" in done

        await session.call_tool("add_activities", {"agent_key": key, "after_activity_id": c["id"],
                                                   "activities": [{"title": "f"}, {"title": "g"}]})
        await session.call_tool("send_message", {"agent_key": key, "body": "take b", "to_agent_key": sub_key})
        inbox = text(await session.call_tool("my_status", {"agent_key": sub_key}))
        assert "master (to you): take b" in inbox and f"{key} · master (your master)" in inbox

        rendered = text(await session.call_tool("open_item", {"agent_key": key}))
        titles = [line.split("#")[1].split(" ", 1)[1] for line in rendered.splitlines() if line[:1].isdigit()]
        assert titles == ["a — worker", "e", "b", "c", "f", "g"]

        await session.call_tool("finish_task", {"agent_key": key, "summary": "shipped", "force": True})
    assert client.get(f"/api/tasks/{task['id']}").json()["status"] == "done"


def test_mcp_endpoint_is_mounted(client):
    response = client.post(
        "/mcp",
        headers={"Accept": "application/json, text/event-stream", "Content-Type": "application/json",
                 "Host": "localhost:8000"},
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}},
    )
    assert response.status_code == 200, response.text
    assert "claim_activity" in response.text


async def test_finish_task_lists_open_activities_and_an_activity_can_be_removed(client, plan):
    task, (a, b, c) = plan
    async with Client(mcp) as session:
        key = key_of(text(await session.call_tool("register_agent", {"workspace": "repo"})))
        await session.call_tool("join_task", {"agent_key": key, "task_id": task["id"]})
        refused = text(await session.call_tool("finish_task", {"agent_key": key, "summary": "x"}))
        assert refused.startswith("Not finished") and f"#{b['id']} b" in refused and "status 'removed'" in refused
        for activity in (a, b):
            await session.call_tool("claim_activity", {"agent_key": key, "activity_id": activity["id"]})
            await session.call_tool("complete_activity", {"agent_key": key, "activity_id": activity["id"], "result": "ok"})
        removal = {"agent_key": key, "activity_id": c["id"], "status": "removed"}
        assert (await session.call_tool("update_activity", removal)).is_error  # not without a reason
        removed = text(await session.call_tool("update_activity", {**removal, "note": "covered by b"}))
        assert removed.startswith(f"Removed #{c['id']}")
        assert "No free activities" in text(await session.call_tool("claim_activity", {"agent_key": key}))
        assert "finished" in text(await session.call_tool("finish_task", {"agent_key": key, "summary": "all done"}))
    assert client.get(f"/api/tasks/{task['id']}").json()["status"] == "done"
    events = client.get(f"/api/tasks/{task['id']}/events").json()
    assert any("removed — covered by b" in e["summary"] for e in events)
