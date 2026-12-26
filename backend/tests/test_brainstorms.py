"""Brainstorms: conversation outside tasks, notes, and the work that comes out of them."""

import pytest
from mcp import Client

from src.mcp_server import mcp
from tests.helpers import hook, text

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


def ask(client, prompt):
    hook(client, "UserPromptSubmit", prompt=prompt)


def reply(client, words):
    hook(client, "Stop", transcript=[{"kind": "text", "text": words}])


async def test_a_discussion_becomes_a_brainstorm_and_then_work(client):
    hook(client, "SessionStart", source="startup")
    ask(client, "What is a second brain?")
    reply(client, "A system outside your head that stores what you know.")
    async with Client(mcp) as session:
        async def call(tool, **args):
            result = await session.call_tool(tool, {"agent_key": "sess", **args})
            return result if result.is_error else text(result)

        noted = await call("note_ideas", title="Lineo as a second brain", notes=[
            {"kind": "idea", "text": "Compile knowledge pages when a task closes"},
            {"kind": "question", "text": "Thread or topic label?"},
            {"kind": "reference", "text": "https://example.org/llm-wiki"}])
        assert "BRAINSTORM #" in noted and "Lineo as a second brain" in noted and "added #" in noted
        assert "Compile knowledge" not in noted  # the agent just wrote it
        brainstorm_id = int(noted.split("BRAINSTORM #")[1].split()[0])

        # the idea turns into work: the task takes the request and points back to the brainstorm
        ask(client, "ok, build the knowledge pages")
        started = await call("start_task", title="Knowledge pages")
        task_id = int(started.split("TASK #")[1].split()[0])
        reply(client, "Started on the pages.")
        assert (await call("note_ideas", notes=[{"text": "x"}])).is_error  # on a task: log_progress instead
        await call("finish_task", summary="pages done", force=True)
        reply(client, "Pages are done.")  # the wrap-up stays on the task

        # the conversation goes back to the same brainstorm
        ask(client, "and what about threads?")
        detail = await call("open_item", conversation=True)
        assert f"#{task_id} Knowledge pages (done)" in detail
        assert "human: What is a second brain?" in detail and "stores what you know" in detail
        assert "human: and what about threads?" in detail
        assert "build the knowledge pages" not in detail and "Pages are done" not in detail

        listed = await call("search", kind="brainstorms")
        assert f"#{brainstorm_id} Lineo as a second brain — 3 notes" in listed and "1 tasks" in listed
        assert f"#{brainstorm_id}" in await call("search", kind="brainstorms", query="second brain ideas")
        assert "No brainstorms" in await call("search", kind="brainstorms", query="kubernetes")

    task_talk = client.get(f"/api/tasks/{task_id}/conversation").json()
    assert [e["type"] for e in task_talk] == ["prompt", "said", "said"]
    out = client.get(f"/api/brainstorms/{brainstorm_id}").json()
    assert out["tasks"] == [{"id": task_id, "title": "Knowledge pages", "status": "done"}]
    assert [n["kind"] for n in out["notes"]] == ["idea", "question", "reference"] and out["messages"] == 3


async def test_a_request_that_is_just_work_leaves_no_brainstorm(client):
    hook(client, "SessionStart", source="startup")
    ask(client, "Fix the login bug")
    async with Client(mcp) as session:
        await session.call_tool("start_task", {"agent_key": "sess", "title": "Fix login"})
    assert client.get("/api/brainstorms?include_untitled=true").json() == []
    assert client.get("/api/tasks").json()[0]["title"] == "Fix login"


async def test_resume_an_earlier_brainstorm_and_human_edits(client):
    hook(client, "SessionStart", source="startup")
    ask(client, "Let's think about pricing")
    async with Client(mcp) as session:
        async def call(tool, **args):
            return text(await session.call_tool(tool, {"agent_key": "sess", **args}))

        first = int((await call("note_ideas", title="Pricing", notes=[{"text": "free self-hosted"}]))
                    .split("BRAINSTORM #")[1].split()[0])
        # another topic, then back to the first one
        other = await call("note_ideas", notes=[])
        assert f"#{first}" in other  # same session, same brainstorm until told otherwise
        client.patch(f"/api/brainstorms/{first}", json={"status": "archived"})
        ask(client, "/brainstorm the logo")
        second = int((await call("open_brainstorm", topic="the logo")).split("Brainstorm #")[1].split()[0])
        assert second != first
        await call("note_ideas", title="Logo")
        joined = await call("open_brainstorm", brainstorm_id=first)
        assert "Pricing — open" in joined and "free self-hosted" in joined
        ask(client, "back to pricing: what about teams?")

    talk = client.get(f"/api/brainstorms/{first}/conversation").json()
    assert [e["payload"]["prompt"] for e in talk] == ["Let's think about pricing", "back to pricing: what about teams?"]
    note = client.post(f"/api/brainstorms/{first}/notes", json={"kind": "decision", "text": "per-seat for teams"})
    assert note.status_code == 201
    assert "✅ decisions:\n- [#2] per-seat for teams" in client.get(f"/api/brainstorms/{first}/conversation.md").text
    assert client.patch(f"/api/brainstorms/{first}", json={"title": "Pricing model"}).json()["title"] == "Pricing model"
    assert client.delete(f"/api/brainstorms/{second}").status_code == 204
    assert client.get(f"/api/brainstorms/{second}").status_code == 404


async def test_sessions_that_started_and_continued_the_work(client):
    hook(client, "SessionStart", session_id="s-a", source="startup")
    hook(client, "UserPromptSubmit", session_id="s-a", prompt="Let's discuss caching")
    async with Client(mcp) as session:
        noted = text(await session.call_tool("note_ideas", {"agent_key": "s-a", "title": "Caching",
                                                             "notes": [{"text": "cache the board"}]}))
        brainstorm_id = int(noted.split("BRAINSTORM #")[1].split()[0])
        started = text(await session.call_tool("start_task", {"agent_key": "s-a", "title": "Board cache", "force": True}))
        task_id = int(started.split("TASK #")[1].split()[0])

        # another session (with a subagent) picks both up later
        hook(client, "SessionStart", session_id="s-b", source="startup")
        await session.call_tool("join_task", {"agent_key": "s-b", "task_id": task_id})
        hook(client, "SubagentStart", session_id="s-b", agent_id="sub1", agent_type="Explore")
        hook(client, "PostToolUse", session_id="s-b", agent_id="sub1", tool_name="Read", tool_input={"file_path": "x"})
        await session.call_tool("finish_task", {"agent_key": "s-b", "summary": "cached", "force": True})
        await session.call_tool("open_brainstorm", {"agent_key": "s-b", "brainstorm_id": brainstorm_id})
        hook(client, "UserPromptSubmit", session_id="s-b", prompt="what about invalidation?")

        detail = text(await session.call_tool("open_item", {"agent_key": "s-b", "ref": f"b{brainstorm_id}"}))
        assert "Sessions: s-a (started it" in detail and "s-b (continued" in detail
        task_text = text(await session.call_tool("open_item", {"agent_key": "s-a", "ref": f"t{task_id}"}))
        assert "Sessions: s-a (started it" in task_text and "s-b (continued" in task_text

    task_sessions = client.get(f"/api/tasks/{task_id}/sessions").json()
    assert [(s["session"], s["started_it"]) for s in task_sessions] == [("s-a", True), ("s-b", False)]
    assert all(s["client"] == "claude" for s in task_sessions)
    # s-a's request went to the task it led to; s-a still started the brainstorm (its notes)
    sessions = client.get(f"/api/brainstorms/{brainstorm_id}").json()["sessions"]
    assert [(s["session"], s["started_it"], s["messages"]) for s in sessions] == [("s-a", True, 0), ("s-b", False, 1)]


async def test_brainstorm_on_a_topic_offers_earlier_discussions_and_joining_moves_the_conversation(client):
    hook(client, "SessionStart", session_id="s-old", source="startup")
    hook(client, "UserPromptSubmit", session_id="s-old", prompt="Let's think about Lineo as a second brain")
    async with Client(mcp) as session:
        noted = text(await session.call_tool("note_ideas", {"agent_key": "s-old", "title": "Lineo as a second brain",
                                                             "notes": [{"text": "knowledge wiki compiled when tasks close"},
                                                                       {"kind": "question", "text": "threads or topic labels?"}]}))
        old_id = int(noted.split("BRAINSTORM #")[1].split()[0])

        hook(client, "SessionStart", session_id="s-new", source="startup")
        assert hook(client, "UserPromptSubmit", session_id="s-new",
                    prompt="/brainstorm back to the knowledge wiki and the threads idea") == {}
        opened = text(await session.call_tool("open_brainstorm", {"agent_key": "s-new",
                                                                   "topic": "back to the knowledge wiki and the threads idea"}))
        fresh_id = int(opened.split("Brainstorm #")[1].split()[0])
        assert f"#{old_id} Lineo as a second brain (2 notes" in opened and "open_brainstorm(brainstorm_id=" in opened
        hook(client, "Stop", session_id="s-new", transcript=[{"kind": "text", "text": "Picking up the wiki."}])

        joined = text(await session.call_tool("open_brainstorm", {"agent_key": "s-new", "brainstorm_id": old_id}))
        assert "knowledge wiki" in joined
        hook(client, "UserPromptSubmit", session_id="s-new", prompt="so, threads?")

    # the brainstorm opened for nothing is gone, its conversation moved to the earlier one
    assert client.get(f"/api/brainstorms/{fresh_id}").status_code == 404
    talk = [e["payload"].get("prompt") or e["payload"].get("text")
            for e in client.get(f"/api/brainstorms/{old_id}/conversation").json()]
    assert talk == ["Let's think about Lineo as a second brain", "/brainstorm back to the knowledge wiki and the threads idea",
                    "Picking up the wiki.", "so, threads?"]


async def test_without_brainstorm_nothing_is_filed(client):
    hook(client, "SessionStart", source="startup")
    ask(client, "what does this function do?")
    reply(client, "It parses the config.")
    ask(client, "and why is it so slow?")
    assert client.get("/api/brainstorms?include_untitled=true").json() == []
    async with Client(mcp) as session:
        # the human asks to keep it after all: the latest request comes with it
        noted = text(await session.call_tool("note_ideas", {"agent_key": "sess", "title": "Config speed",
                                                             "notes": [{"text": "cache the parsed config"}]}))
    brainstorm_id = int(noted.split("BRAINSTORM #")[1].split()[0])
    prompts = [e["payload"].get("prompt") for e in client.get(f"/api/brainstorms/{brainstorm_id}/conversation").json()]
    assert prompts == ["and why is it so slow?"]


async def test_an_idle_brainstorm_ends_and_asks_to_be_distilled(client, db):
    from datetime import datetime, timedelta

    from src.db.models import Brainstorm

    hook(client, "SessionStart", source="startup")
    ask(client, "/brainstorm pricing")
    async with Client(mcp) as session:
        opened = text(await session.call_tool("open_brainstorm", {"agent_key": "sess", "topic": "pricing"}))
    brainstorm_id = int(opened.split("Brainstorm #")[1].split()[0])
    reply(client, "Per seat, maybe.")
    ask(client, "and for teams?")
    db.get(Brainstorm, brainstorm_id).updated_at = datetime.utcnow() - timedelta(hours=4)
    db.commit()

    out = hook(client, "UserPromptSubmit", prompt="unrelated: how do I run the tests?")
    assert f"Distill brainstorm #{brainstorm_id}" in out["hookSpecificOutput"]["additionalContext"]
    prompts = [e["payload"].get("prompt") for e in client.get(f"/api/brainstorms/{brainstorm_id}/conversation").json()]
    assert "unrelated: how do I run the tests?" not in prompts and "and for teams?" in prompts


async def test_brainstorm_is_refused_on_an_open_task(client):
    hook(client, "SessionStart", source="startup")
    async with Client(mcp) as session:
        await session.call_tool("start_task", {"agent_key": "sess", "title": "Work"})
        refused = await session.call_tool("open_brainstorm", {"agent_key": "sess"})
    assert refused.is_error and "You are on task #" in text(refused)


def test_the_human_can_unlink_a_task_from_its_brainstorm(client, db):
    from src.db.models import Brainstorm, Task

    task = client.post("/api/tasks", json={"title": "t", "workspace": "repo"}).json()
    brainstorm = Brainstorm(title="b", workspace="repo", status="open")
    db.add(brainstorm)
    db.commit()
    assert client.put(f"/api/tasks/{task['id']}", json={"brainstorm_id": brainstorm.id}).json()["brainstorm_id"] == brainstorm.id
    assert client.put(f"/api/tasks/{task['id']}", json={"brainstorm_id": None}).json()["brainstorm_id"] is None
    assert client.put(f"/api/tasks/{task['id']}", json={"brainstorm_id": 999}).status_code == 404
    assert db.get(Task, task["id"]) is not None


async def test_the_agent_links_a_task_to_the_brainstorm_the_human_names(client):
    hook(client, "SessionStart", source="startup")
    ask(client, "Let's discuss pricing")
    async with Client(mcp) as session:
        async def call(tool, **args):
            result = await session.call_tool(tool, {"agent_key": "sess", **args})
            return result if result.is_error else text(result)

        pricing = int((await call("note_ideas", title="Pricing", notes=[{"text": "free self-hosted"}]))
                      .split("BRAINSTORM #")[1].split()[0])
        missing = await call("start_task", title="Nope", brainstorm_id=999)
        assert missing.is_error and "Brainstorm 999 not found" in text(missing)
        assert client.get("/api/tasks").json() == []  # nothing created

        # "do the billing page, it comes out of the pricing discussion"
        started = await call("start_task", title="Billing page", brainstorm_id=pricing)
        task_id = int(started.split("TASK #")[1].split()[0])
        assert client.get(f"/api/tasks/{task_id}").json()["brainstorm_id"] == pricing

        assert "no longer linked" in await call("update_task", brainstorm_id=0)
        assert client.get(f"/api/tasks/{task_id}").json()["brainstorm_id"] is None
        assert f"now comes out of brainstorm #{pricing} Pricing" in await call("update_task", brainstorm_id=pricing,
                                                                             task_id=task_id)
    events = client.get(f"/api/tasks/{task_id}/events").json()
    assert any(e["summary"] == f"claude linked the task to brainstorm #{pricing} 'Pricing'" for e in events)


async def test_a_title_renames_and_another_brainstorm_starts_a_new_discussion(client):
    hook(client, "SessionStart", source="startup")
    ask(client, "/brainstorm Lineo as a second brain")
    async with Client(mcp) as session:
        async def call(tool, **args):
            return text(await session.call_tool(tool, {"agent_key": "sess", **args}))

        first = int((await call("open_brainstorm", topic="Lineo as a second brain")).split("Brainstorm #")[1].split()[0])
        await call("note_ideas", title="Second brain", notes=[{"text": "knowledge pages"}])
        renamed = await call("note_ideas", title="Lineo as a second brain")
        assert f"BRAINSTORM #{first} Lineo as a second brain" in renamed
        reply(client, "Sure.")
        ask(client, "now threads, a different thing")  # no topic guessing: still the same discussion
        reply(client, "A thread is a line of work.")

        ask(client, "/brainstorm")
        opened = await call("open_brainstorm")
        second = int(opened.split("Brainstorm #")[1].split()[0])
        assert second != first and f"Distill brainstorm #{first}" in opened
        reply(client, "Go on.")

    kept = [e["payload"].get("prompt") or e["payload"].get("text")
            for e in client.get(f"/api/brainstorms/{first}/conversation").json()]
    assert kept == ["/brainstorm Lineo as a second brain", "Sure.", "now threads, a different thing", "A thread is a line of work."]
    moved = [e["payload"].get("prompt") or e["payload"].get("text")
             for e in client.get(f"/api/brainstorms/{second}/conversation").json()]
    assert moved == ["/brainstorm", "Go on."]


def test_clean_up_empty_brainstorms(client, db):
    from datetime import datetime, timedelta

    from src.db.models import Brainstorm, BrainstormNote, Task

    old = datetime.utcnow() - timedelta(hours=1)
    empty = Brainstorm(workspace="repo", status="open", updated_at=old)
    recent = Brainstorm(workspace="repo", status="open")
    titled = Brainstorm(title="kept", workspace="repo", status="open", updated_at=old)
    noted = Brainstorm(workspace="repo", status="open", updated_at=old)
    with_task = Brainstorm(workspace="repo", status="open", updated_at=old)
    elsewhere = Brainstorm(workspace="other", status="open", updated_at=old)
    db.add_all([empty, recent, titled, noted, with_task, elsewhere])
    db.commit()
    db.add(BrainstormNote(brainstorm_id=noted.id, kind="idea", text="x"))
    task = client.post("/api/tasks", json={"title": "t", "workspace": "repo"}).json()
    db.get(Task, task["id"]).brainstorm_id = with_task.id
    db.commit()
    kept = {recent.id, titled.id, noted.id, with_task.id, elsewhere.id}
    empty_id = empty.id

    assert client.post("/api/brainstorms/cleanup?workspace=repo").json() == {"deleted": [empty_id]}
    left = {b["id"] for b in client.get("/api/brainstorms?include_untitled=true").json()}
    assert left == kept
