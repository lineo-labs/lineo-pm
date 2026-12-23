"""Shared helpers for hook and MCP tests."""


def hook(client, event, **payload):
    payload.setdefault("session_id", "sess")
    payload.setdefault("cwd", "/home/me/code/repo")
    payload["hook_event_name"] = event
    response = client.post(f"/api/agent-hooks/claude/{event}", json=payload)
    assert response.status_code == 200, response.text
    return response.json()


def context_of(output):
    return output.get("hookSpecificOutput", {}).get("additionalContext", "")


def text(result) -> str:
    return "\n".join(block.text for block in result.content if getattr(block, "text", None))


def join(client, task_id, key="sess"):
    """Attach an agent (registered through a hook) to a task, as join_task would."""
    from src.db.database import SessionLocal
    from src.services import plan_service

    db = SessionLocal()
    try:
        agent = plan_service.require_agent(db, key)
        plan_service.join_task(db, agent, task_id)
    finally:
        db.close()
