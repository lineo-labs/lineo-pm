"""The project map given at session start, and opening its entries."""

import pytest
from mcp import Client

from src.mcp_server import mcp
from src.services import knowledge_service, map_service, plan_service, usage_service
from tests.helpers import context_of, hook, text

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


def new_session(client, session_id="later"):
    return context_of(hook(client, "SessionStart", session_id=session_id, source="startup"))


async def test_a_new_session_gets_the_index_and_opens_what_it_needs(client):
    hook(client, "SessionStart", source="startup")
    hook(client, "UserPromptSubmit", prompt="Let's discuss the storage")
    async with Client(mcp) as session:
        async def call(tool, **args):
            return text(await session.call_tool(tool, {"agent_key": "sess", **args}))

        assert "not described yet" in new_session(client, "first")
        await call("describe_project", about="A memory for coding agents.")
        noted = await call("note_ideas", title="Storage", notes=[
            {"kind": "decision", "text": "Postgres, because of the locks"}, {"kind": "idea", "text": "maybe a cache"}])
        brainstorm = int(noted.split("BRAINSTORM #")[1].split()[0])
        thread = int((await call("start_thread", title="Persistence", goal="nothing is lost")).split("THREAD #")[1].split()[0])
        started = await call("start_task", title="Add the schema", thread_id=thread, activities=[{"title": "tables"}], force=True)
        task = int(started.split("TASK #")[1].split()[0])
        activity = int(started.split("#")[2].split()[0])
        page = int((await call("update_page", title="Schema", what="the tables", add=[
            {"kind": "decision", "text": "one migration per change"}])).split("PAGE #")[1].split()[0])
        await call("finish_task", summary="Schema added. With details nobody needs in an index.")

        seen = new_session(client)
        assert "PROJECT MAP — repo: A memory for coding agents." in seen
        assert f"t{task} Add the schema" in seen and "Schema added." in seen and "details nobody needs" not in seen
        assert f"th{thread} Persistence — 1/1 tasks done: nothing is lost" in seen
        assert f"Postgres, because of the locks (b{brainstorm})" in seen and f"one migration per change (p{page})" in seen
        assert f"b{brainstorm} Storage" in seen and f"p{page} Schema  ~" in seen
        assert "maybe a cache" not in seen  # the index says where, not everything

        assert "maybe a cache" in await call("open_item", ref=f"b{brainstorm}")
        assert "the tables" in await call("open_item", ref=f"P{page}")
        assert "Goal: nothing is lost" in await call("open_item", ref=f"th{thread}")
        assert "Outcome: Schema added." in await call("open_item", ref=f"t#{task}")
        assert "tables" in await call("open_item", ref=f"a{activity}")
        # the request that led to the task is filed under it
        assert "Let's discuss the storage" in await call("open_item", ref=f"t{task}", conversation=True)
        for wrong in ("x1", "12", "p99999"):
            result = await session.call_tool("open_item", {"agent_key": "sess", "ref": wrong})
            assert result.is_error


def test_the_map_stays_within_budget_and_keeps_every_section(db):
    agent = plan_service.upsert_agent(db, "s", "claude", workspace="big")
    from src.services import brainstorm_service, knowledge_service, thread_service

    for i in range(40):
        plan_service.create_task(db, f"Open work number {i} with a rather long title that goes on", workspace="big")
        knowledge_service.update_page(db, agent, title=f"Topic {i}", what="w " * 200,
                                      add=[{"kind": "decision", "text": f"decision {i} " + "because " * 60}])
    thread_service.create(db, "The line", "a goal " * 80, workspace="big")
    brainstorm_service.start(db, agent, title="A discussion")
    text = map_service.render_map(db, "big")
    assert usage_service.estimate(text) <= map_service.MAP_BUDGET
    for section in ("OPEN TASKS", "LINES OF WORK", "RECENT DECISIONS", "KNOWLEDGE", "DISCUSSIONS"):
        assert section in text
    shown = sum(1 for line in text.splitlines() if line.startswith("  t") and "Open work" in line)
    assert f"+{40 - shown} more: search(kind='tasks')" in text


def test_workspaces_do_not_mix_and_an_empty_one_says_so(client, plan, db):
    assert "demo" in client.get("/api/map?workspace=repo").text
    other = client.get("/api/map?workspace=other").text
    assert "demo" not in other and "Nothing recorded yet" in other


def test_an_empty_memory_suggests_lineo_init_until_something_is_there(db):
    def suggested(workspace):
        return "/lineo-init" in map_service.render_map(db, workspace)

    assert suggested("new") and "Nothing recorded yet" in map_service.render_map(db, "new")
    plan_service.create_task(db, "Some work", workspace="new")
    assert suggested("new")  # tasks alone don't say what the project is
    map_service.describe(db, "new", "A shop.")
    assert not suggested("new")

    agent = plan_service.upsert_agent(db, "me", "claude", workspace="pages")
    knowledge_service.update_page(db, agent, title="Schema", what="the tables")
    assert "p1 Schema" in map_service.render_map(db, "pages") and not suggested("pages")


def test_the_start_message_is_short(client, plan):
    out = new_session(client)
    rules = out.split("PROJECT MAP")[0]
    assert usage_service.estimate(rules) <= 320


def test_description_is_bounded(db):
    with pytest.raises(plan_service.PlanError):
        map_service.describe(db, "repo", "x" * (map_service.MAX_ABOUT + 1))


def test_the_human_reads_and_writes_the_description(client, plan, db):
    seen = client.get("/api/project?workspace=repo").json()
    assert seen["about"] is None and "demo" in seen["map"] and 0 < seen["map_tokens"] <= seen["map_budget"]
    saved = client.put("/api/project", json={"workspace": "repo", "about": "  A shop.\n Online. "}).json()
    assert saved["about"] == "A shop. Online." and saved["updated_by"] is None and "repo: A shop. Online." in saved["map"]
    assert "repo: A shop. Online." in new_session(client)

    agent = plan_service.upsert_agent(db, "writer", "claude", workspace="repo")
    map_service.describe(db, "repo", "A bigger shop.", agent)
    assert client.get("/api/project?workspace=repo").json()["updated_by"] == agent.name
    for wrong in ({"workspace": "repo", "about": " "}, {"workspace": "", "about": "x"},
                  {"workspace": "repo", "about": "x" * (map_service.MAX_ABOUT + 1)}):
        assert client.put("/api/project", json=wrong).status_code in (400, 409, 422)
    assert client.get("/api/project?workspace=repo").json()["about"] == "A bigger shop."


async def test_an_agent_without_hooks_gets_rules_and_map_by_registering(client, plan):
    from src.mcp_server.server import INSTRUCTIONS

    assert "register_agent" in INSTRUCTIONS and usage_service.estimate(INSTRUCTIONS) <= 130
    async with Client(mcp) as session:
        joined = text(await session.call_tool("register_agent", {"agent_key": "plain", "workspace": "repo"}))
    assert "agent_key is 'plain'" in joined and "join_task" in joined and "PROJECT MAP — repo" in joined
