from tests.helpers import context_of, hook, join


def test_rest_board_and_activities(client, plan):
    task, (a, b, c) = plan
    tid = task["id"]
    client.put(f"/api/tasks/{tid}/activities/{b['id']}", json={"title": "B"})
    client.delete(f"/api/tasks/{tid}/activities/{c['id']}")
    assert [x["title"] for x in client.get(f"/api/tasks/{tid}/activities").json()] == ["a", "B"]
    assert client.get(f"/api/tasks/{tid}").json()["version"] == 5

    card = client.get("/api/tasks").json()[0]
    assert card["activities_total"] == 2 and card["status"] == "todo" and card["created_by"] == "human"
    assert client.get("/api/tasks?workspace=other").json() == []
    assert client.get("/api/workspaces").json() == ["repo"]
    assert client.get("/api/tasks/999/activities").status_code == 404


def test_human_task_with_activities(client):
    r = client.post("/api/tasks", json={"title": "t", "activities": [{"title": "x"}, {"title": "y", "description": "how"}]})
    acts = client.get(f"/api/tasks/{r.json()['id']}/activities").json()
    assert [(x["title"], x["description"]) for x in acts] == [("x", None), ("y", "how")]


def test_session_start_shows_map_and_workspace_from_cwd(client, plan):
    out = context_of(hook(client, "SessionStart", source="startup"))
    assert "agent_key is 'sess'" in out and "PROJECT MAP — repo" in out and "demo" in out
    agent = next(x for x in client.get("/api/agents").json() if x["key"] == "sess")
    assert agent["workspace"] == "repo" and agent["task_id"] is None


def test_questions_are_not_nagged_but_work_without_a_task_is(client, plan):
    hook(client, "SessionStart")
    assert hook(client, "UserPromptSubmit", prompt="what does this function do?") == {}
    assert hook(client, "PostToolUse", tool_name="Read", tool_input={"file_path": "x.py"}) == {}
    out = context_of(hook(client, "PostToolUse", tool_name="Edit", tool_input={"file_path": "x.py"}))
    assert "without a task" in out and "start_task" in out
    # once per request
    assert hook(client, "PostToolUse", tool_name="Edit", tool_input={"file_path": "y.py"}) == {}
    hook(client, "UserPromptSubmit", prompt="now fix the bug")
    assert "without a task" in context_of(hook(client, "PostToolUse", tool_name="Write"))
    events = client.get("/api/events").json()
    assert any(e["type"] == "prompt" and "fix the bug" in e["summary"] for e in events)


def test_mid_run_intervention_flow(client, plan):
    task, (a, b, c) = plan
    tid = task["id"]
    hook(client, "SessionStart")
    join(client, tid)
    sub = context_of(hook(client, "SubagentStart", agent_id="sub1", agent_type="Explore"))
    assert "agent_key is 'sess:sub1'" in sub and f"TASK #{tid}" in sub

    assert hook(client, "PostToolUse", tool_name="Read", tool_input={"file_path": "x.py"}) == {}
    client.put(f"/api/tasks/{tid}/activities/{b['id']}", json={"description": "use postgres"})
    client.post(f"/api/tasks/{tid}/activities", json={"title": "e"})
    client.post(f"/api/tasks/{tid}/messages", json={"body": "skip the docs"})

    notice = context_of(hook(client, "PostToolUse", tool_name="Bash", tool_input={"command": "ls"}))
    assert "ACTIVITY CHANGES" in notice and "+ added" in notice and "HUMAN: skip the docs" in notice
    assert hook(client, "PostToolUse", tool_name="Bash", tool_input={"command": "ls"}) == {}
    sub_notice = context_of(hook(client, "PostToolUse", agent_id="sub1", agent_type="Explore", tool_name="Grep"))
    assert "ACTIVITY CHANGES" in sub_notice

    agents = client.get(f"/api/tasks/{tid}/agents").json()
    master = next(x for x in agents if x["key"] == "sess")
    assert next(x for x in agents if x["key"] == "sess:sub1")["parent_agent_id"] == master["id"]
    events = client.get(f"/api/tasks/{tid}/events").json()
    assert any(e["type"] == "tool_call" and "ls" in e["summary"] for e in events)


def test_pause_holds_and_resume_releases(client, plan):
    task, _ = plan
    tid = task["id"]
    hook(client, "SessionStart")
    join(client, tid)
    client.post(f"/api/tasks/{tid}/pause")
    denied = hook(client, "PreToolUse", tool_name="Edit")
    assert denied["hookSpecificOutput"]["permissionDecision"] == "deny"
    assert "PAUSED" in denied["hookSpecificOutput"]["permissionDecisionReason"]
    assert hook(client, "PreToolUse", tool_name="mcp__lineo__wait_for_human") == {}
    assert hook(client, "Stop", stop_hook_active=True)["decision"] == "block"
    assert client.post(f"/api/tasks/{tid}/resume").json()["status"] == "in_progress"
    assert hook(client, "PreToolUse", tool_name="Edit") == {}


def test_stop_task_halts_agent_and_frees_it(client, plan):
    task, _ = plan
    tid = task["id"]
    hook(client, "SessionStart")
    join(client, tid)
    client.post(f"/api/tasks/{tid}/cancel")
    denied = hook(client, "PreToolUse", tool_name="Bash")
    assert "STOPPED" in denied["hookSpecificOutput"]["permissionDecisionReason"]
    assert hook(client, "Stop") == {}
    agent = next(x for x in client.get("/api/agents").json() if x["key"] == "sess")
    assert agent["task_id"] is None and agent["status"] == "idle"


def test_stop_does_not_nag_agents_without_a_task(client, plan):
    hook(client, "SessionStart")
    assert hook(client, "Stop") == {}


def test_stop_blocked_once_while_task_has_open_activities(client, plan):
    task, _ = plan
    hook(client, "SessionStart")
    join(client, task["id"])
    out = hook(client, "Stop", stop_hook_active=False)
    assert out["decision"] == "block" and "open activities" in out["reason"]
    assert hook(client, "Stop", stop_hook_active=True) == {}


def test_stop_delivers_human_message_even_when_active(client, plan):
    task, _ = plan
    hook(client, "SessionStart")
    join(client, task["id"])
    client.post(f"/api/tasks/{task['id']}/messages", json={"body": "wait, one more thing"})
    out = hook(client, "Stop", stop_hook_active=True)
    assert out["decision"] == "block" and "one more thing" in out["reason"]


def test_transcript_from_hook_script(client, plan):
    task, (a, *_rest) = plan
    hook(client, "SessionStart")
    join(client, task["id"])
    hook(client, "PostToolUse", tool_name="Read", workspace="lineo-pm",
         transcript=[{"kind": "thinking", "text": "Plan: read first"}, {"kind": "text", "text": "On it."}])
    events = client.get(f"/api/tasks/{task['id']}/events").json()
    assert {e["type"] for e in events} >= {"thinking", "said"}
    agent = next(x for x in client.get("/api/agents").json() if x["key"] == "sess")
    assert agent["workspace"] == "lineo-pm"


def test_hooks_require_token_when_configured(client, monkeypatch):
    from src.setup import setup

    monkeypatch.setattr(setup, "LINEO_TOKEN", "secret")
    assert client.post("/api/agent-hooks/claude/Stop", json={}).status_code == 401
    ok = client.post("/api/agent-hooks/claude/Stop", json={}, headers={"Authorization": "Bearer secret"})
    assert ok.status_code == 200


def test_opencode_child_sessions_form_a_tree(client, plan):
    task, _ = plan
    start = client.post("/api/agent-hooks/opencode/SessionStart",
                        json={"session_id": "oc1", "hook_event_name": "SessionStart", "workspace": "repo"}).json()
    assert "agent_key is 'oc1'" in start["context"]
    join(client, task["id"], key="oc1")
    child = client.post("/api/agent-hooks/opencode/SubagentStart",
                        json={"session_id": "oc2", "parent_session_id": "oc1", "hook_event_name": "SubagentStart",
                              "agent_name": "general"}).json()
    assert "agent_key is 'oc2'" in child["context"]
    agents = {a["key"]: a for a in client.get(f"/api/tasks/{task['id']}/agents").json()}
    assert agents["oc2"]["parent_agent_id"] == agents["oc1"]["id"] and agents["oc2"]["kind"] == "opencode"


def test_setup_instructions_for_agents(client):
    import json
    import re

    page = client.get("/setup")
    assert page.status_code == 200 and "markdown" in page.headers["content-type"]
    body = page.text
    assert "which agent are you?" in body
    assert "## Claude Code" in body and "## opencode" in body and "## Any other agent" in body
    assert "http://testserver/mcp" in body and "/setup/claude/lineo-hook.mjs" in body
    assert "/setup/opencode/lineo.js" in body and '"type": "remote"' in body

    claude = client.get("/setup?client=claude").text
    assert "## opencode" not in claude
    blocks = [json.loads(b) for b in re.findall(r"```json\n(.*?)```", claude, re.S)]
    settings = blocks[1]
    assert settings["env"]["LINEO_URL"] == "http://testserver"
    assert set(settings["hooks"]) >= {"SessionStart", "PreToolUse", "PostToolUse", "Stop"}
    assert "lineo-hook.mjs" in settings["hooks"]["Stop"][0]["hooks"][0]["command"]

    assert "lineo" in client.get("/setup/claude/lineo-hook.mjs").text
    assert "LineoPlugin" in client.get("/setup/opencode/lineo.js").text
    assert "register_agent" in client.get("/setup?client=other").text
    assert client.get("/setup?client=nope").status_code == 422


def test_setup_installs_the_commands(client):
    for path in (".claude/commands", ".opencode/command"):
        assert f"for c in brainstorm lineo-init; do curl -fsS http://testserver/setup/commands/$c.md -o {path}/$c.md" \
            in client.get("/setup").text
    # a client without commands is told to read the file
    assert "http://testserver/setup/commands/lineo-init.md" in client.get("/setup?client=other").text
    for name in ("brainstorm", "lineo-init"):
        command = client.get(f"/setup/commands/{name}.md")
        assert command.status_code == 200 and command.text.startswith("---\ndescription: ")
        assert "markdown" in command.headers["content-type"]
    assert client.get("/setup/commands/other.md").status_code == 422


def test_the_init_command_names_real_tools(client):
    """Its text is the whole feature: a renamed tool would break it silently."""
    import re

    from src.mcp_server import server

    body = client.get("/setup/commands/lineo-init.md").text
    save = body.split("## 3.")[1]
    tools = set(re.findall(r"`([a-z]+_[a-z]+)`", save))
    assert tools == {"start_task", "describe_project", "update_page", "start_thread", "update_thread",
                     "complete_activity", "finish_task"}
    assert all(hasattr(server, tool) for tool in tools)
