"""Threads: lines of work over several tasks, their context for agents, and the human's edits."""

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


async def test_an_agent_works_along_a_thread(client):
    hook(client, "SessionStart", source="startup")
    async with Client(mcp) as session:
        async def call(tool, **args):
            result = await session.call_tool(tool, {"agent_key": "sess", **args})
            return result if result.is_error else text(result)

        first = task_id_of(await call("start_task", title="Conversation per task", force=True))
        await call("finish_task", summary="requests and replies kept per task", force=True)

        started = await call("start_thread", title="Lineo as a memory", goal="a new agent finds the why of past work",
                             task_ids=[first], planned=[{"title": "Knowledge pages"}, {"title": "Wiki export"}])
        thread_id = int(started.split("THREAD #")[1].split()[0])
        assert f"#{first} Conversation per task (done)" in started and "Knowledge pages (todo)" in started
        whole = await call("open_item", ref=f"th{thread_id}")
        assert f"✓ #{first} Conversation per task — done" in whole and "requests and replies kept per task" in whole
        assert "○" in whole and "Knowledge pages — todo" in whole

        # new work that looks part of the thread gets a hint; with thread_id it gets the context
        hinted = await call("start_task", title="Compile knowledge pages for the memory", force=True)
        assert f"update_task(thread_id={thread_id})" in hinted
        joined = await call("update_task", thread_id=thread_id)
        assert "Goal: a new agent finds the why of past work" in joined and "← this task" in joined

        finished = await call("finish_task", summary="pages compiled on finish", force=True)
        assert f"update_thread(thread_id={thread_id}, summary=…, missing=…)" in finished
        updated = await call("update_thread", thread_id=thread_id, summary="Conversation and pages done; export missing",
                             notes=[{"kind": "question", "text": "Markdown or HTML export?"},
                                    {"kind": "decision", "text": "pages are compiled by the finishing agent"}])
        assert "summary saved; 2 notes added" in updated and "Markdown" not in updated
        whole = await call("open_item", ref=f"th{thread_id}")
        assert "Where we are: Conversation and pages done" in whole and "❓ Markdown or HTML export?" in whole

        assert (await call("update_task")).is_error  # nothing to change
        assert (await call("update_task", thread_id=0, brainstorm_id=999)).is_error  # and nothing half done
        assert "← this task" in await call("open_item", ref="t")
        assert "is off any thread" in await call("update_task", thread_id=0)
        assert "← this task" in await call("update_task", thread_id=thread_id)
        assert "planned #" in await call("update_thread", thread_id=thread_id, planned=[{"title": "Search in pages"}])

        # what is missing has its own place, and the map shows it instead of the summary
        assert "missing saved" in await call("update_thread", thread_id=thread_id, missing="Export, then search")
        assert "Missing: Export, then search" in await call("open_item", ref=f"th{thread_id}")
        line = next(x for x in client.get("/api/map?workspace=repo").text.splitlines() if x.startswith(f"  th{thread_id} "))
        assert "missing: Export, then search" in line and "Conversation and pages done" not in line
        await call("update_thread", thread_id=thread_id, missing="")
        assert "Conversation and pages done" in client.get("/api/map?workspace=repo").text

        listed = await call("search", kind="threads")
        assert f"#{thread_id} Lineo as a memory — active, 2 done · 0 now · 3 planned" in listed

        # a later session picks up a planned task and gets the thread with it
        planned = next(t for t in client.get(f"/api/threads/{thread_id}").json()["tasks"] if t["title"] == "Wiki export")
        hook(client, "SessionStart", session_id="later", source="startup")
        resumed = text(await session.call_tool("join_task", {"agent_key": "later", "task_id": planned["id"]}))
        assert "THREAD #%d Lineo as a memory" % thread_id in resumed and "Markdown or HTML export?" in resumed

    detail = client.get(f"/api/threads/{thread_id}").json()
    assert [t["title"] for t in detail["tasks"]] == ["Conversation per task", "Knowledge pages", "Wiki export",
                                                     "Compile knowledge pages for the memory", "Search in pages"]
    assert detail["summary_by_agent_id"] is not None and detail["open_questions"] == 1
    card = next(t for t in client.get("/api/tasks").json() if t["id"] == first)
    assert card["thread_id"] == thread_id and card["thread_title"] == "Lineo as a memory"


def test_the_human_edits_a_thread(client):
    a = client.post("/api/tasks", json={"title": "a", "workspace": "repo"}).json()
    b = client.post("/api/tasks", json={"title": "b", "workspace": "repo"}).json()
    thread = client.post("/api/threads", json={"title": "Line", "workspace": "repo", "task_ids": [a["id"]]}).json()
    tid = thread["id"]
    assert [t["id"] for t in thread["tasks"]] == [a["id"]]

    added = client.post(f"/api/threads/{tid}/tasks", json={"task_id": b["id"]}).json()
    planned = client.post(f"/api/threads/{tid}/tasks", json={"title": "c"}).json()
    ids = [t["id"] for t in planned["tasks"]]
    assert ids[:2] == [a["id"], b["id"]] and planned["tasks"][2]["status"] == "todo" and len(added["tasks"]) == 2
    reordered = client.post(f"/api/threads/{tid}/reorder", json={"ordered_task_ids": list(reversed(ids))}).json()
    assert [t["id"] for t in reordered["tasks"]] == list(reversed(ids))
    assert client.post(f"/api/threads/{tid}/reorder", json={"ordered_task_ids": ids[:1]}).status_code == 400

    removed = client.delete(f"/api/threads/{tid}/tasks/{b['id']}").json()
    assert b["id"] not in [t["id"] for t in removed["tasks"]]
    assert client.get(f"/api/tasks/{b['id']}").json()["thread_id"] is None
    assert client.put(f"/api/tasks/{b['id']}", json={"thread_id": tid}).json()["thread_id"] == tid

    note = client.post(f"/api/threads/{tid}/notes", json={"kind": "question", "text": "why?"}).json()
    assert client.patch(f"/api/threads/{tid}/notes/{note['id']}", json={"resolved": True}).json()["resolved"]
    patched = client.patch(f"/api/threads/{tid}", json={"status": "paused", "summary": "halfway", "goal": "ship"}).json()
    assert patched["status"] == "paused" and patched["summary"] == "halfway" and patched["summary_by_agent_id"] is None
    assert client.patch(f"/api/threads/{tid}", json={"status": "nope"}).status_code == 422
    assert [t["id"] for t in client.get("/api/threads?status=paused").json()] == [tid]

    assert client.delete(f"/api/threads/{tid}").status_code == 204
    assert client.get(f"/api/tasks/{a['id']}").json()["thread_id"] is None  # tasks stay, off the line


async def test_a_brainstorm_becomes_a_thread_and_can_feed_several(client):
    hook(client, "SessionStart", source="startup")
    hook(client, "UserPromptSubmit", prompt="Let's discuss the memory")
    async with Client(mcp) as session:
        noted = text(await session.call_tool("note_ideas", {"agent_key": "sess", "title": "Memory", "notes": [
            {"text": "knowledge pages"}, {"text": "wiki export"},
            {"kind": "question", "text": "who compiles them?"}, {"kind": "decision", "text": "no embeddings"}]}))
    brainstorm_id = int(noted.split("BRAINSTORM #")[1].split()[0])
    ideas = [n for n in client.get(f"/api/brainstorms/{brainstorm_id}").json()["notes"] if n["kind"] == "idea"]

    thread = client.post(f"/api/brainstorms/{brainstorm_id}/thread",
                         json={"goal": "remember the why", "idea_ids": [ideas[0]["id"]]}).json()
    assert thread["title"] == "Memory" and [t["title"] for t in thread["tasks"]] == ["knowledge pages"]
    assert {(n["kind"], n["text"]) for n in thread["notes"]} == {("question", "who compiles them?"),
                                                                ("decision", "no embeddings")}
    assert [b["id"] for b in thread["fed_by"]] == [brainstorm_id]

    other = client.post("/api/threads", json={"title": "Exports", "brainstorm_id": brainstorm_id}).json()
    assert {t["id"] for t in client.get(f"/api/brainstorms/{brainstorm_id}/threads").json()} == {thread["id"], other["id"]}
    assert len(other["fed_notes"]) == 2
    unlinked = client.delete(f"/api/threads/{other['id']}/brainstorms/{brainstorm_id}").json()
    assert unlinked["fed_by"] == []


async def test_a_thread_gathers_the_pages_its_tasks_wrote(client):
    hook(client, "SessionStart", source="startup")
    async with Client(mcp) as session:
        async def call(tool, **args):
            return text(await session.call_tool(tool, {"agent_key": "sess", **args}))

        task = task_id_of(await call("start_task", title="Login", force=True))
        await call("update_page", title="Authentication", what="how users sign in")
        await call("update_page", title="Sessions", what="how long they last")
        await call("finish_task", summary="done", force=True)
        other = task_id_of(await call("start_task", title="Unrelated", force=True))
        await call("update_page", title="Billing", what="invoices")
        thread = client.post("/api/threads", json={"title": "Access", "workspace": "repo"}).json()["id"]
        assert client.get(f"/api/threads/{thread}/pages").json() == []

        ended = client.get(f"/api/tasks/{task}").json()["updated_at"]
        client.post(f"/api/threads/{thread}/tasks", json={"task_id": task})
        assert [p["title"] for p in client.get(f"/api/threads/{thread}/pages").json()] == ["Sessions", "Authentication"]
        seen = await call("open_item", ref=f"th{thread}")
        assert "Knowledge its tasks wrote:" in seen and "Authentication" in seen and "Billing" not in seen

        # filing finished work (and taking it back) doesn't change when it ended; open work counts as touched
        assert client.get(f"/api/tasks/{task}").json()["updated_at"] == ended
        client.delete(f"/api/threads/{thread}/tasks/{task}")
        assert client.get(f"/api/tasks/{task}").json()["updated_at"] == ended
        assert client.get(f"/api/threads/{thread}/pages").json() == []
        before = client.get(f"/api/tasks/{other}").json()["updated_at"]
        client.post(f"/api/threads/{thread}/tasks", json={"task_id": other})
        assert client.get(f"/api/tasks/{other}").json()["updated_at"] > before
    assert client.get("/api/threads/999/pages").status_code == 404
