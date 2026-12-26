"""Hooks of tools running in parallel, sends that fail, and what the Claude Code script lets out."""

import json
import os
import shutil
import subprocess
import threading
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config

from src.db.models import Agent, AgentEvent, TaskLabel
from src.services import plan_service as ps

BACKEND = Path(__file__).resolve().parents[1]
SCRIPT = BACKEND.parent / "integrations/claude-code/scripts/lineo-hook.mjs"


def hook(client, event, **payload):
    response = client.post(f"/api/agent-hooks/claude/{event}", json={
        "hook_event_name": event, "session_id": "par", "workspace": "repo", **payload})
    assert response.status_code == 200, response.text
    return response.json()


def test_parallel_hooks_store_each_block_and_label_once(client, plan, db):
    task, _ = plan
    blocks = [{"kind": "text", "text": f"message {i}", "uuid": f"u{i // 2}"} for i in range(6)]  # two per message
    usage = [{"id": "m1", "input": 1, "output": 2}]
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda _: hook(client, "PostToolUse", tool_name="Read", transcript=blocks, usage=usage), range(8)))
    assert db.query(Agent).filter(Agent.key == "par").count() == 1
    ps.join_task(db, db.query(Agent).filter(Agent.key == "par").one(), task["id"])
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda _: hook(client, "PostToolUse", tool_name="Read", model="new-model", transcript=blocks), range(8)))
    db.expire_all()
    said = [e.payload["text"] for e in db.query(AgentEvent).filter(AgentEvent.type == "said")]
    assert sorted(said) == [f"message {i}" for i in range(6)]
    assert db.query(TaskLabel).filter(TaskLabel.key == "model", TaskLabel.value == "new-model").count() == 1


def test_the_migration_removes_stored_copies_only(tmp_path):
    engine = sa.create_engine(f"sqlite:///{tmp_path}/old.db")
    config = Config(str(BACKEND / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND / "alembic"))

    def migrate(revision):
        with engine.begin() as connection:
            config.attributes["connection"] = connection
            command.upgrade(config, revision)

    migrate("0003")
    rows = [("said", {"uuid": "a", "text": "one"}), ("said", {"uuid": "a", "text": "one"}),
            ("said", {"uuid": "a", "text": "two"}), ("thinking", {"uuid": "a", "text": "one"}),
            ("said", {"text": "no uuid"}), ("said", {"text": "no uuid"}), ("prompt", {"prompt": "x"})]
    with engine.begin() as connection:
        for kind, payload in rows:
            connection.execute(sa.text("INSERT INTO agent_events (type, summary, payload, ts) VALUES (:t, '', :p, '2026-01-01')"),
                               {"t": kind, "p": json.dumps(payload)})
    migrate("head")
    with engine.connect() as connection:
        left = connection.execute(sa.text("SELECT id, source_id FROM agent_events ORDER BY id")).all()
    assert [tuple(r) for r in left] == [(1, "a:said:0"), (3, "a:said:1"), (4, "a:thinking:0"), (5, None), (6, None), (7, None)]


@pytest.fixture
def lineo():
    """A server that records what the script sends and answers with `status`."""
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            self.server.got.append(json.loads(body))
            self.send_response(self.server.status)
            self.end_headers()
            self.wfile.write(b'{"ok": 1}')

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    server.got, server.status = [], 200
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server
    server.shutdown()


@pytest.mark.skipif(not shutil.which("node") or not SCRIPT.exists(), reason="needs node and the hook script")
def test_the_script_keeps_what_was_not_received_and_sends_only_what_is_used(lineo, tmp_path):
    transcript = tmp_path / "t.jsonl"

    def say(text):
        with transcript.open("a") as f:
            f.write(json.dumps({"type": "assistant", "uuid": text, "message": {
                "id": text, "model": "m", "content": [{"type": "text", "text": text}]}}) + "\n")

    def run(event="PostToolUse", **payload):
        out = subprocess.run(["node", str(SCRIPT), event], capture_output=True, text=True, timeout=20, input=json.dumps({
            "hook_event_name": event, "session_id": "s", "cwd": str(tmp_path), "transcript_path": str(transcript),
            "tool_name": "Write", "tool_input": {"file_path": "a.py", "content": "SECRET"},
            "tool_response": {"content": "SECRET"}, **payload}),
            env={**os.environ, "LINEO_URL": f"http://127.0.0.1:{lineo.server_port}", "TMPDIR": str(tmp_path)})
        assert out.returncode == 0
        return out.stdout

    say("perché")
    lineo.status = 500
    assert run() == ""
    lineo.status = 200
    assert run() == '{"ok": 1}'
    say("second")
    run()
    run()
    sent = [[e["text"] for e in p.get("transcript", [])] for p in lineo.got]
    assert sent == [["perché"], ["perché"], ["second"], []]
    assert "SECRET" not in json.dumps(lineo.got) and lineo.got[0]["tool_input"] == {"file_path": "a.py"}
    run("PreToolUse", tool_name="mcp__lineo__open_item")
    assert len(lineo.got) == 4  # never held: no call
    run("PreToolUse")
    assert len(lineo.got) == 5
