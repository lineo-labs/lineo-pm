"""The session's agent distills brainstorms when Lineo asks: incremental, notes valid at once."""

import pytest
from mcp import Client

from src.mcp_server import mcp
from tests.helpers import hook, text

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


def exchange(client, prompt, answer, **extra):
    hook(client, "UserPromptSubmit", prompt=prompt, **extra)
    return hook(client, "Stop", transcript=[{"kind": "text", "text": answer}], **extra)


async def test_a_long_discussion_is_distilled_once_when_the_agent_stops(client):
    hook(client, "SessionStart", source="startup")
    async with Client(mcp) as session:
        async def call(tool, **args):
            result = await session.call_tool(tool, {"agent_key": "sess", **args})
            return result if result.is_error else text(result)

        hook(client, "UserPromptSubmit", prompt="/brainstorm threads as containers of tasks")
        await call("open_brainstorm", topic="threads as containers of tasks")
        assert hook(client, "Stop", transcript=[{"kind": "text", "text": "A thread is a line of work."}]) == {}
        exchange(client, "who creates the threads?", "Both could.")
        out = exchange(client, "and can a brainstorm feed several threads of tasks?", "Probably yes.")
        # 6 messages, none distilled: the stop is held once with the request
        assert out["decision"] == "block" and "Distill brainstorm #" in out["reason"] and "6 messages" in out["reason"]
        brainstorm_id = int(out["reason"].split("Distill brainstorm #")[1].split()[0])
        again = hook(client, "Stop", stop_hook_active=True)
        assert again == {}  # never twice in a row

        first = await call("note_ideas", brainstorm_id=brainstorm_id, title="Threads",
                           summary="Threads group tasks toward a goal; who creates them is open.",
                           notes=[{"text": "a thread is a line of work"},
                                  {"kind": "question", "text": "who creates the threads?"}])
        question_id = int(first.split("❓ questions:\n- [#")[1].split("]")[0])
        idea_id = int(first.split("💡 ideas:\n- [#")[1].split("]")[0])
        assert "Where the discussion is: Threads group tasks" in first and "0 messages since" in first

        # the human answers: a later distillation turns the question into a decision
        exchange(client, "both create them, and yes a brainstorm can feed several", "Noted.")
        status = client.get(f"/api/brainstorms/{brainstorm_id}").json()
        assert status["undistilled"] == 2 and status["distilled_at"]
        second = await call("note_ideas", brainstorm_id=brainstorm_id, resolve=[question_id], supersede=[idea_id],
                            notes=[{"kind": "decision", "text": "both the human and agents create threads"},
                                   {"text": "a thread is a metro line of tasks"}])
        assert f"[#{question_id}] who creates the threads? (answered)" in second
        assert f"[#{idea_id}] a thread is a line of work (superseded)" in second
        wrong = await call("note_ideas", brainstorm_id=brainstorm_id, resolve=[idea_id])
        assert wrong.is_error and "only questions can be resolved" in text(wrong)

    notes = {n["text"]: n for n in client.get(f"/api/brainstorms/{brainstorm_id}").json()["notes"]}
    assert notes["who creates the threads?"]["resolved"] and notes["a thread is a line of work"]["superseded"]
    assert client.get(f"/api/brainstorms/{brainstorm_id}").json()["undistilled"] == 0


async def test_another_brainstorm_and_tasks_ask_to_distill_what_they_leave(client):
    hook(client, "SessionStart", source="startup")
    async with Client(mcp) as session:
        async def call(tool, key="sess", **args):
            return text(await session.call_tool(tool, {"agent_key": key, **args}))

        hook(client, "UserPromptSubmit", prompt="/brainstorm pricing for teams and seats")
        await call("open_brainstorm", topic="pricing for teams and seats")
        hook(client, "Stop", transcript=[{"kind": "text", "text": "Per-seat pricing could work for teams."}])
        exchange(client, "what about seats for small teams pricing?", "A free tier for small teams.")
        assert "No brainstorms" in await call("list_brainstorms")  # untitled and without notes: provisional
        # another discussion: the pricing one left behind should be distilled
        hook(client, "UserPromptSubmit", prompt="/brainstorm the board UI refresh")
        assert "The conversation left this discussion" in await call("open_brainstorm", topic="the board UI refresh")

        # a task coming out of a discussion: fix its decisions first
        hook(client, "SessionStart", session_id="s2", source="startup")
        hook(client, "UserPromptSubmit", session_id="s2", prompt="/brainstorm Lineo as a second brain")
        await call("open_brainstorm", key="s2", topic="Lineo as a second brain")
        hook(client, "Stop", session_id="s2", transcript=[{"kind": "text", "text": "Pages per task."}])
        exchange(client, "pages compiled when the task closes, by the agent", "Yes.", session_id="s2")
        hook(client, "UserPromptSubmit", session_id="s2", prompt="ok")
        started = await call("start_task", key="s2", title="Knowledge pages", force=True)
        assert "This task comes out of a discussion" in started and "note_ideas(brainstorm_id=" in started


def test_the_human_edits_notes_and_summary(client, db):
    from src.db.models import Brainstorm, BrainstormNote

    brainstorm = Brainstorm(title="b", workspace="repo", status="open")
    db.add(brainstorm)
    db.commit()
    note = BrainstormNote(brainstorm_id=brainstorm.id, kind="question", text="why?")
    db.add(note)
    db.commit()
    url = f"/api/brainstorms/{brainstorm.id}"
    assert client.patch(f"{url}/notes/{note.id}", json={"resolved": True}).json()["resolved"]
    assert client.patch(url, json={"summary": "we know why"}).json()["summary"] == "we know why"
    assert client.delete(f"{url}/notes/{note.id}").status_code == 204
    assert client.get(url).json()["notes"] == []
