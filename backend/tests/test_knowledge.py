"""Knowledge pages: compiled by agents as they finish tasks, given to agents starting related work."""

import pytest
from mcp import Client

from src.mcp_server import mcp
from tests.helpers import hook, text

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


def task_id_of(started: str) -> int:
    return int(started.split("TASK #")[1].split()[0])


async def test_pages_grow_with_the_work_and_reach_the_next_agent(client):
    hook(client, "SessionStart", source="startup")
    async with Client(mcp) as session:
        async def call(tool, key="sess", **args):
            result = await session.call_tool(tool, {"agent_key": key, **args})
            return result if result.is_error else text(result)

        first = task_id_of(await call("start_task", title="Similar task matching by content", force=True))
        finished = await call("finish_task", summary="matching uses description and summary", force=True)
        assert "No page covers this yet" in finished and "update_page(title=" in finished

        created = await call("update_page", title="Similar task matching",
                             what="How start_task spots the same work under another title.",
                             how="rank_similar: keywords weighted by rarity; title full weight, body half.",
                             add=[{"kind": "decision", "text": "no embeddings: unstable with few tasks"},
                                  {"kind": "pitfall", "text": "word based: 'pricing' does not find 'billing'"},
                                  {"kind": "code", "text": "backend/src/services/plan_service.py: rank_similar"},
                                  {"kind": "question", "text": "semantic matching at hundreds of tasks?"}])
        page_id = int(created.split("PAGE #")[1].split()[0])
        assert "4 items added" in created and " pitfall, #" in created and "weighted by rarity" not in created
        assert f"← task #{first}" in await call("open_item", ref=f"p{page_id}")
        assert (await call("update_page", page_id=page_id)).is_error  # nothing to change

        # the next related task gets the essentials, and is asked to update the page when done
        hook(client, "SessionStart", session_id="later", source="startup")
        started = await call("start_task", key="later", title="Similar task matching with branch bonus", force=True)
        assert f"📄 #{page_id} Similar task matching" in started and "no embeddings" in started
        assert "semantic matching" not in started  # questions are not part of the brief
        second = task_id_of(started)
        done = await call("finish_task", key="later", summary="branch adds a bonus", force=True)
        assert f"page #{page_id} Similar task matching" in done

        page = await call("open_item", ref=f"p{page_id}")
        question = int(page.split("❓ [#")[1].split("]")[0])
        updated = await call("update_page", key="later", page_id=page_id, resolve=[question],
                             add=[{"kind": "decision", "text": "same branch: +0.05"}], change="branch bonus")
        assert "1 resolved" in updated
        page = await call("open_item", ref=f"p{page_id}")
        assert "(closed)" in page and f"Shaped by tasks: #{first}, #{second}" in page

        found = await call("search", kind="pages", query="matching rarity")
        assert f"#{page_id} Similar task matching — 5 items" in found

    detail = client.get(f"/api/knowledge/{page_id}").json()
    assert [r["change"] for r in detail["revisions"]][0] == "branch bonus" and len(detail["revisions"]) == 2
    assert [t["id"] for t in detail["task_list"]] == [first, second]
    md = client.get(f"/api/knowledge/{page_id}/markdown").text
    assert md.startswith("# Similar task matching") and "## Decisions" in md and "- no embeddings: unstable with few tasks — task #%d" % first in md
    assert "semantic matching" not in md  # answered questions leave the exported page
    assert "## Similar task matching" in client.get("/api/knowledge/export.md").text
    assert [p["id"] for p in client.get(f"/api/tasks/{second}/pages").json()] == [page_id]
    assert client.delete(f"/api/knowledge/{page_id}").status_code == 204
    assert client.get(f"/api/knowledge/{page_id}").status_code == 404


async def test_an_outdated_page_is_kept_but_not_given_to_agents(client):
    hook(client, "SessionStart", source="startup")
    async with Client(mcp) as session:
        async def call(tool, **args):
            return text(await session.call_tool(tool, {"agent_key": "sess", **args}))

        await call("start_task", title="Invoice numbering", force=True)
        created = await call("update_page", title="Invoice numbering", what="How invoices get their number.",
                             add=[{"kind": "decision", "text": "one sequence per year: the law asks for it"}])
        page_id = int(created.split("PAGE #")[1].split()[0])
        workspace = client.get(f"/api/knowledge/{page_id}").json()["workspace"]

        def known() -> tuple[str, list[str]]:
            decisions = client.get("/api/decisions", params={"workspace": workspace}).json()
            return client.get("/api/project", params={"workspace": workspace}).json()["map"], [d["text"] for d in decisions]

        project_map, decisions = known()
        assert f"p{page_id} " in project_map and decisions == ["one sequence per year: the law asks for it"]

        assert "marked outdated" in await call("update_page", page_id=page_id, outdated=True)
        project_map, decisions = known()
        assert "Invoice numbering  ~" not in project_map and "one sequence" not in project_map and decisions == []
        assert "OUTDATED" in await call("open_item", ref=f"p{page_id}")
        assert "(outdated)" in await call("search", query="invoice", kind="pages")

        # the human can bring it back
        assert client.patch(f"/api/knowledge/{page_id}", json={"outdated": False}).json()["outdated"] is False
        assert known()[1]


def test_decisions_come_from_pages_threads_and_brainstorms(client):
    thread = client.post("/api/threads", json={"title": "Checkout", "workspace": "shop"}).json()
    client.post(f"/api/threads/{thread['id']}/notes", json={"kind": "decision", "text": "Pay on delivery: few cards"})
    client.post(f"/api/threads/{thread['id']}/notes", json={"kind": "question", "text": "Refunds?"})
    found = client.get("/api/decisions", params={"workspace": "shop"}).json()
    assert [(d["source"], d["source_id"], d["text"]) for d in found] == [
        ("thread", thread["id"], "Pay on delivery: few cards")]
    assert client.get("/api/decisions", params={"workspace": "other"}).json() == []
