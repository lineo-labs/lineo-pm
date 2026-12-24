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
        assert "BRAINSTORM #" in noted and "Lineo as a second brain" in noted and "💡 ideas:" in noted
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
        detail = await call("get_brainstorm", conversation=True)
        assert f"#{task_id} Knowledge pages (done)" in detail
        assert "human: What is a second brain?" in detail and "stores what you know" in detail
        assert "human: and what about threads?" in detail
        assert "build the knowledge pages" not in detail and "Pages are done" not in detail

        listed = await call("list_brainstorms")
        assert f"#{brainstorm_id} Lineo as a second brain — 3 notes" in listed and "1 tasks" in listed
        assert f"#{brainstorm_id}" in await call("list_brainstorms", query="second brain ideas")
        assert "No brainstorms" in await call("list_brainstorms", query="kubernetes")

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
        ask(client, "Different topic: the logo")
        second = client.get("/api/brainstorms?include_untitled=true").json()[0]["id"]
        assert second != first
        joined = await call("join_brainstorm", brainstorm_id=first)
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
        await session.call_tool("join_brainstorm", {"agent_key": "s-b", "brainstorm_id": brainstorm_id})
        hook(client, "UserPromptSubmit", session_id="s-b", prompt="what about invalidation?")

        detail = text(await session.call_tool("get_brainstorm", {"agent_key": "s-b", "brainstorm_id": brainstorm_id}))
        assert "Sessions: s-a (started it" in detail and "s-b (continued" in detail
        task_text = text(await session.call_tool("get_task", {"agent_key": "s-a", "task_id": task_id}))
        assert "Sessions: s-a (started it" in task_text and "s-b (continued" in task_text

    task_sessions = client.get(f"/api/tasks/{task_id}/sessions").json()
    assert [(s["session"], s["started_it"]) for s in task_sessions] == [("s-a", True), ("s-b", False)]
    assert all(s["client"] == "claude" for s in task_sessions)
    # s-a's request went to the task it led to; s-a still started the brainstorm (its notes)
    sessions = client.get(f"/api/brainstorms/{brainstorm_id}").json()["sessions"]
    assert [(s["session"], s["started_it"], s["messages"]) for s in sessions] == [("s-a", True, 0), ("s-b", False, 1)]


async def test_a_new_session_is_pointed_to_the_discussion_it_continues(client):
    hook(client, "SessionStart", session_id="s-old", source="startup")
    hook(client, "UserPromptSubmit", session_id="s-old", prompt="Let's think about Lineo as a second brain")
    async with Client(mcp) as session:
        noted = text(await session.call_tool("note_ideas", {"agent_key": "s-old", "title": "Lineo as a second brain",
                                                             "notes": [{"text": "knowledge wiki compiled when tasks close"},
                                                                       {"kind": "question", "text": "threads or topic labels?"}]}))
        old_id = int(noted.split("BRAINSTORM #")[1].split()[0])

        hook(client, "SessionStart", session_id="s-new", source="startup")
        out = hook(client, "UserPromptSubmit", session_id="s-new", prompt="back to the knowledge wiki and the threads idea")
        hint = out["hookSpecificOutput"]["additionalContext"]
        assert f"brainstorm #{old_id} Lineo as a second brain (2 notes" in hint
        assert f"join_brainstorm(brainstorm_id={old_id})" in hint

        # only the first request of a new discussion gets the hint, and unrelated requests none
        again = hook(client, "UserPromptSubmit", session_id="s-new", prompt="and the threads idea: more about threads?")
        assert "earlier discussion" not in str(again)
        hook(client, "SessionStart", session_id="s-other", source="startup")
        other = hook(client, "UserPromptSubmit", session_id="s-other", prompt="how do I configure docker compose?")
        assert "earlier discussion" not in str(other)

        joined = text(await session.call_tool("join_brainstorm", {"agent_key": "s-new", "brainstorm_id": old_id}))
        assert "knowledge wiki" in joined


async def test_an_off_topic_request_does_not_join_the_current_brainstorm(client):
    hook(client, "SessionStart", source="startup")
    ask(client, "Let's think about Lineo as a second brain")
    async with Client(mcp) as session:
        async def call(tool, **args):
            return text(await session.call_tool(tool, {"agent_key": "sess", **args}))

        first = int((await call("note_ideas", title="Lineo as a second brain",
                                notes=[{"text": "knowledge pages compiled when tasks close"}]))
                    .split("BRAINSTORM #")[1].split()[0])
        # on topic and follow-ups stay; a bug report about the UI is another topic
        ask(client, "and the knowledge pages: who compiles them when tasks close?")
        ask(client, "ok")
        ask(client, "the board UI doesn't refresh by itself, cards stay stale after an agent finishes")
        started = await call("start_task", title="Board refresh bug")
        task_id = int(started.split("TASK #")[1].split()[0])

    task = client.get(f"/api/tasks/{task_id}").json()
    assert task["brainstorm_id"] is None
    prompts = [e["payload"]["prompt"] for e in client.get(f"/api/brainstorms/{first}/conversation").json()]
    assert prompts == ["Let's think about Lineo as a second brain",
                       "and the knowledge pages: who compiles them when tasks close?", "ok"]
    assert [b["id"] for b in client.get("/api/brainstorms?include_untitled=true").json()] == [first]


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

        assert "no longer linked" in await call("link_brainstorm", brainstorm_id=None)
        assert client.get(f"/api/tasks/{task_id}").json()["brainstorm_id"] is None
        assert f"now comes out of brainstorm #{pricing} Pricing" in await call("link_brainstorm", brainstorm_id=pricing,
                                                                                 task_id=task_id)
    events = client.get(f"/api/tasks/{task_id}/events").json()
    assert any(e["summary"] == f"claude linked the task to brainstorm #{pricing} 'Pricing'" for e in events)


async def test_a_new_title_starts_a_new_brainstorm_instead_of_renaming(client):
    hook(client, "SessionStart", source="startup")
    ask(client, "Lineo as a second brain: knowledge pages")
    async with Client(mcp) as session:
        async def call(tool, **args):
            return text(await session.call_tool(tool, {"agent_key": "sess", **args}))

        first = int((await call("note_ideas", title="Lineo as a second brain", notes=[{"text": "knowledge pages"}]))
                    .split("BRAINSTORM #")[1].split()[0])
        ask(client, "ok")  # a follow-up: same brainstorm
        reply(client, "Sure.")
        ask(client, "now threads: how do you picture them as knowledge pages containers?")
        reply(client, "A thread is a line of work.")
        second = await call("note_ideas", title="Threads", notes=[{"text": "a line of work toward a goal"}])
        second_id = int(second.split("BRAINSTORM #")[1].split()[0])
        assert second_id != first and "Threads" in second

    kept = client.get(f"/api/brainstorms/{first}").json()
    assert kept["title"] == "Lineo as a second brain" and [n["text"] for n in kept["notes"]] == ["knowledge pages"]
    moved = [e["payload"].get("prompt") or e["payload"].get("text")
             for e in client.get(f"/api/brainstorms/{second_id}/conversation").json()]
    assert moved == ["now threads: how do you picture them as knowledge pages containers?", "A thread is a line of work."]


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
