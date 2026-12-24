"""The digest: what changed in a period, grouped by line of work."""

import pytest
from mcp import Client

from src.mcp_server import mcp
from tests.helpers import hook, text

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


async def test_the_period_story_across_threads_decisions_pages_and_discussions(client):
    hook(client, "SessionStart", source="startup")
    hook(client, "UserPromptSubmit", prompt="Let's discuss the memory of the agents")
    async with Client(mcp) as session:
        async def call(tool, **args):
            return text(await session.call_tool(tool, {"agent_key": "sess", **args}))

        noted = await call("note_ideas", title="Agent memory", notes=[
            {"kind": "decision", "text": "pages are written by agents"},
            {"kind": "question", "text": "lint the pages?"}])
        brainstorm_id = int(noted.split("BRAINSTORM #")[1].split()[0])
        thread = await call("start_thread", title="Memory", goal="agents find the why", brainstorm_id=brainstorm_id)
        thread_id = int(thread.split("THREAD #")[1].split()[0])
        started = await call("start_task", title="Knowledge pages", thread_id=thread_id, force=True)
        task_id = int(started.split("TASK #")[1].split()[0])
        await call("finish_task", summary="Pages per topic. Written on finish.", force=True)
        await call("update_page", title="Knowledge pages", what="the manual", add=[{"kind": "decision", "text": "Markdown export"}])
        await call("update_thread", thread_id=thread_id, summary="pages done", notes=[{"kind": "decision", "text": "one page per topic"}])
        other = await call("start_task", title="Fix the logo", force=True)
        digest_md = await call("get_digest", days=1)

    data = client.get("/api/digest?days=1").json()
    totals = data["totals"]
    assert totals["tasks_finished"] == 1 and totals["tasks_moving"] == 1 and totals["pages"] == 1
    [line] = data["threads"]
    assert line["id"] == thread_id and line["summary"] == "pages done" and [t["id"] for t in line["tasks"]] == [task_id]
    # decisions of the thread and of the brainstorm that feeds it, and its open question
    assert {d["text"] for d in line["decisions"]} == {"pages are written by agents", "one page per topic"}
    assert [q["text"] for q in line["questions"]] == ["lint the pages?"]
    assert [t["title"] for t in data["other_tasks"]] == ["Fix the logo"]
    assert data["pages"][0]["title"] == "Knowledge pages" and data["pages"][0]["created"]
    assert data["discussions"][0]["id"] == brainstorm_id

    assert digest_md.startswith("# What changed today — repo")
    assert "## ⟿ Memory (active, 1/1 stops)" in digest_md and f"- ✓ #{task_id} Knowledge pages — Pages per topic." in digest_md
    assert "- ✅ one page per topic" in digest_md and "## Knowledge" in digest_md and "📄 Knowledge pages (new)" in digest_md
    assert "Written on finish" not in digest_md  # only the first sentence of a summary
    assert int(other.split("TASK #")[1].split()[0]) != task_id
