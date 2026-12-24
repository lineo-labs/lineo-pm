"""Token usage per task and activity, and Lineo's own share of it."""

import pytest
from mcp import Client

from src.mcp_server import mcp
from tests.helpers import hook, text

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


def usage(message_id, ts, output, input=10, cache_read=1000, cache_write=50, model="claude-opus-5-5"):
    return {"id": message_id, "model": model, "ts": ts, "input": input, "output": output,
            "cache_read": cache_read, "cache_write": cache_write, "reasoning": 0}


async def test_tokens_are_filed_per_task_and_activity_with_lineos_share(client):
    from datetime import datetime, timedelta

    start = hook(client, "SessionStart", source="startup")
    assert "LINEO" in start["hookSpecificOutput"]["additionalContext"]
    async with Client(mcp) as session:
        async def call(tool, **args):
            return text(await session.call_tool(tool, {"agent_key": "sess", **args}))

        started = await call("start_task", title="Tokens", activities=[{"title": "one"}, {"title": "two"}], force=True)
        task_id = int(started.split("TASK #")[1].split()[0])
        one, two = (int(started.split("#")[i].split()[0]) for i in (2, 3))
        now = datetime.utcnow()
        # the same reply repeated in one batch and again in the next: counted once
        hook(client, "PostToolUse", tool_name="Bash", usage=[usage("m1", now.isoformat() + "Z", 100),
                                                             usage("m1", now.isoformat() + "Z", 100)])
        hook(client, "PostToolUse", tool_name="Bash", usage=[usage("m1", now.isoformat() + "Z", 100)])
        await call("complete_activity", activity_id=one, result="done")
        await call("claim_activity", activity_id=two)
        later = (datetime.utcnow() + timedelta(seconds=1)).isoformat() + "Z"
        hook(client, "Stop", usage=[usage("m2", later, 40, model="claude-haiku-4-5")])

    card = next(t for t in client.get("/api/tasks").json() if t["id"] == task_id)
    tokens = card["tokens"]
    assert tokens["output"] == 140 and tokens["input"] == 20 and tokens["cache_read"] == 2000
    assert tokens["lineo_in"] > 0 and tokens["lineo_out"] > 0

    detail = client.get(f"/api/tasks/{task_id}/usage").json()
    assert detail["per_activity"][str(one)]["output"] == 100 and detail["per_activity"][str(two)]["output"] == 40
    assert {m["model"]: m["output"] for m in detail["per_model"]} == {"claude-opus-5-5": 100, "claude-haiku-4-5": 40}
    assert detail["per_agent"][0]["name"] == "claude"
    assert {"start_task", "complete_activity", "claim_activity"} <= set(detail["lineo"])
    assert detail["lineo"]["start_task"]["out"] > 0 and detail["lineo"]["start_task"]["in"] > 0


def test_usage_outside_tasks_goes_to_the_brainstorm(client, db):
    from src.db.models import TokenUsage

    hook(client, "SessionStart", source="startup")
    from src.services import brainstorm_service, plan_service

    hook(client, "UserPromptSubmit", prompt="/brainstorm pricing")
    brainstorm_service.open_for_agent(db, plan_service.require_agent(db, "sess"), "pricing")
    hook(client, "Stop", transcript=[{"kind": "text", "text": "Per seat."}], usage=[usage("b1", None, 30)])
    row = db.query(TokenUsage).filter(TokenUsage.message_id == "b1").one()
    assert row.task_id is None and row.brainstorm_id is not None and row.output == 30
    brainstorm = client.get(f"/api/brainstorms/{row.brainstorm_id}").json()
    assert brainstorm["tokens"]["output"] == 30 and brainstorm["tokens"]["input"] == 10


def test_a_thread_sums_the_tokens_of_its_tasks(client, db):
    from src.db.models import TokenUsage

    tasks = [client.post("/api/tasks", json={"title": title}).json()["id"] for title in ("a", "b")]
    for i, (task_id, output) in enumerate(zip(tasks, (100, 40))):
        db.add(TokenUsage(message_id=f"t{i}", task_id=task_id, input=10, output=output))
    db.commit()
    thread = client.post("/api/threads", json={"title": "Line", "task_ids": tasks}).json()
    assert thread["tokens"]["output"] == 140 and thread["tokens"]["input"] == 20
    listed = next(t for t in client.get("/api/threads").json() if t["id"] == thread["id"])
    assert listed["tokens"]["output"] == 140
