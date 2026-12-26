"""`search` finds every kind of entry; `open_item` without a number opens the agent's own."""

import pytest
from mcp import Client

from src.mcp_server.server import mcp
from src.services import brainstorm_service, knowledge_service, plan_service, thread_service

pytestmark = pytest.mark.anyio


def text(result) -> str:
    return "\n".join(c.text for c in result.content)


@pytest.fixture
def filled(db):
    agent = plan_service.upsert_agent(db, "me", "claude", workspace="repo")
    plan_service.create_task(db, "Payment retries", workspace="repo")
    done = plan_service.create_task(db, "Payment export", workspace="repo")
    done.status = "done"
    plan_service.create_task(db, "Sidebar colours", workspace="repo")
    thread_service.create(db, "Payment line", "reliable payment", workspace="repo")
    agent.brainstorm_id = brainstorm_service.start(db, agent, title="Payment ideas").id
    knowledge_service.update_page(db, agent, title="Payment", what="how payment works")
    db.commit()


async def call(session, tool, **args):
    return await session.call_tool(tool, {"agent_key": "me", **args})


async def test_search_covers_every_kind(client, filled):
    async with Client(mcp) as session:
        found = text(await call(session, "search", query="payment"))
        for title in ("Payment retries", "Payment export", "Payment line", "Payment ideas", "how payment works"):
            assert title in found
        assert "Sidebar" not in found
        listed = text(await call(session, "search"))
        assert "Sidebar colours" in listed and "Payment export" not in listed  # without a query: what is open
        assert "Nothing found" in text(await call(session, "search", query="kubernetes"))
        assert "Payment line" not in text(await call(session, "search", query="payment", kind="page"))
        old = text(await call(session, "search", until="2020-01-01"))
        assert "Nothing found" in old
        for wrong in ({"kind": "people"}, {"kind": "pages", "branch": "dev"}, {"kind": "pages", "status": "open"}):
            assert (await call(session, "search", **wrong)).is_error


async def test_open_item_opens_your_own(client, filled, db):
    async with Client(mcp) as session:
        assert "Payment ideas" in text(await call(session, "open_item"))  # no task: the current brainstorm
        assert (await call(session, "open_item", ref="t")).is_error
        thread = thread_service.listing(db, "repo")[0].id
        await call(session, "start_task", title="Refunds", thread_id=thread, force=True)
        mine = text(await call(session, "open_item"))
        assert "'Refunds'" in mine and "Payment line" in mine and "this task" in mine
        assert text(await call(session, "open_item", ref="th")).startswith(f"THREAD #{thread}")
        assert (await call(session, "open_item", ref="p")).is_error
