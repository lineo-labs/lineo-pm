"""Endpoint receiving lifecycle hooks from agent clients.

Claude Code hooks (and the opencode plugin) POST their JSON input here. Lineo
records the activity, builds the master → subagent tree, stores what agents
write and reason (when the hook script forwards transcript entries), and
answers with hook output that injects task changes and human messages into
the running agent, or holds it when the human paused/stopped its task.

Agent identity: the master is keyed by the client session id, a subagent by
`<session id>:<agent id>` (Claude Code) or by its own session id with a
`parent_session_id` (opencode). The workspace is the repository the agent
runs in: sent by the hook script (git root) or derived from `cwd`.
"""

import posixpath

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from src.db.models import Activity, Agent, AgentEvent, Task
from src.db.database import get_db
from src.security import require_token
from src.services import brainstorm_service, map_service, plan_service, thread_service, usage_service

router = APIRouter(prefix="/agent-hooks", tags=["agent-hooks"], dependencies=[Depends(require_token)])

LINEO_TOOL_PREFIXES = ("mcp__lineo__", "lineo_")
TODO_TOOLS = {"TodoWrite", "todowrite"}
CONTEXT_EVENTS = {"SessionStart", "UserPromptSubmit", "PostToolUse", "SubagentStart"}
# tools that change the workspace: using one without a task means work is happening off the board
WORK_TOOLS = {"Edit", "Write", "MultiEdit", "NotebookEdit", "edit", "write", "patch", "multiedit"}


def _is_lineo_tool(tool_name: str) -> bool:
    return tool_name.startswith(LINEO_TOOL_PREFIXES) or "lineo" in tool_name.lower()


def _keys(payload: dict) -> tuple[str, str | None]:
    """Return (agent key, parent key) for the hook payload."""
    session = str(payload.get("session_id") or "unknown")
    if payload.get("agent_id"):
        return f"{session}:{payload['agent_id']}", session
    return session, payload.get("parent_session_id")


def _workspace(payload: dict) -> str | None:
    if payload.get("workspace"):
        return str(payload["workspace"])[:255]
    cwd = str(payload.get("cwd") or "").replace("\\", "/").rstrip("/")
    return posixpath.basename(cwd) or None


def _text(value) -> str | None:
    """A non-empty string from the payload (Claude Code may send `model` as an object)."""
    if isinstance(value, dict):
        value = value.get("id") or value.get("display_name")
    return str(value).strip() or None if value else None


def _tool_summary(tool_name: str, tool_input: dict | None) -> str:
    tool_input = tool_input or {}
    for field in ("command", "file_path", "path", "pattern", "url", "description", "prompt"):
        value = tool_input.get(field)
        if isinstance(value, str) and value:
            return f"{tool_name}: {value.replace(chr(10), ' ')[:160]}"
    return tool_name


def protocol(agent: Agent) -> str:
    """How to use Lineo, injected at session start. Every session pays for it: keep it short."""
    return (
        f"LINEO is this project's memory and board. Your agent_key is '{agent.key}': pass it to every Lineo tool.\n"
        "- CONTEXT: before re-reading the project or asking the human again, `open_item` what your request needs.\n"
        "- WORK (editing files, commands that change things) goes on a TASK: `join_task` if an open one matches (it "
        "also resumes or reopens it), otherwise `start_task` with a title and the first activities. Questions need "
        "no task: just answer.\n"
        "- One ACTIVITY at a time: `claim_activity`, work, `complete_activity` with a short result; `add_activities` "
        "you discover; `finish_task` with a summary once all are done or removed. Subagents join your task: tell "
        "them which activity id to claim.\n"
        "- DISCUSSIONS are kept only if the human asks (`/brainstorm`, \"keep this discussion\"): `open_brainstorm`, "
        "then `note_ideas`. If others produce ideas worth keeping, suggest `/brainstorm` once.\n"
        "- [LINEO] notices bring the human's edits, messages and requests: follow them, answer with `send_message`. "
        "If the task is paused call `wait_for_human` and do nothing else.\n"
        "- `log_progress` keeps short notes (done / next / caveats); `my_status` gives them back."
    )


def _context_for(db: Session, agent: Agent, with_status: bool = False) -> str:
    parts = [protocol(agent)]
    task = db.get(Task, agent.task_id) if agent.task_id else None
    if task is not None and task.status in plan_service.OPEN_TASK_STATUSES:
        parts.append("You are on this task:\n" + plan_service.render_task(db, task))
        thread = thread_service.context_for(db, task)
        if thread:
            parts.append(thread)
        agent.last_seen_version = task.version
    else:
        parts.append(map_service.render_map(db, agent.workspace))
    if with_status:
        parts.append(plan_service.render_agent_status(db, agent))
    return "\n\n".join(parts)


@router.post("/{client}/{event}")
def handle_hook(client: str, event: str, payload: dict, db: Session = Depends(get_db)):
    """Record a hook event and return the hook output for the client.

    What the answer puts into the agent's context is measured as Lineo's share of the tokens.
    """
    output = _handle(client, event, payload, db)
    text = usage_service.hook_text(output)
    if text:
        try:
            agent = db.query(Agent).filter(Agent.key == _keys(payload)[0]).first()
            kind = "session_start" if (payload.get("hook_event_name") or event) in ("SessionStart", "SubagentStart") else "notice"
            usage_service.track(db, agent, "in", kind, text)
        except Exception:
            db.rollback()
    return output


def _handle(client: str, event: str, payload: dict, db: Session) -> dict:
    event = payload.get("hook_event_name") or event
    key, parent_key = _keys(payload)
    name = payload.get("agent_type") or payload.get("agent_name")
    known = db.query(Agent).filter(Agent.key == key).first()
    agent = plan_service.upsert_agent(
        db, key, name=name or (None if known else client), kind=client, parent_key=parent_key,
        workspace=_workspace(payload), branch=_text(payload.get("branch")), model=_text(payload.get("model")),
    )

    if payload.get("transcript") or payload.get("usage"):
        home = brainstorm_service.conversation_home(db, agent)
        if payload.get("transcript"):
            plan_service.add_transcript(db, agent, payload["transcript"], brainstorm_id=home.id if home else None)
        if payload.get("usage"):
            try:
                usage_service.add_usage(db, agent, payload["usage"], brainstorm_id=home.id if home else None)
            except Exception:  # counting tokens must never cost the agent its notices or holds
                db.rollback()

    context: str | None = None
    if event == "SessionStart":
        plan_service.log_event(db, "session_start", f"{agent.name} session started", agent,
                               payload={"source": payload.get("source"), "workspace": agent.workspace})
        plan_service.unread_messages(db, agent, mark_read=True)
        context = _context_for(db, agent, with_status=payload.get("source") in ("compact", "resume", "clear"))

    elif event == "SubagentStart":
        plan_service.log_event(db, "subagent_start", f"{agent.name} subagent started", agent)
        context = _context_for(db, agent)

    elif event == "UserPromptSubmit":
        prompt = str(payload.get("prompt") or "").strip()
        hint = None
        if prompt:
            # outside an open task the request continues the brainstorm the human opened, if any;
            # one it leaves (idle for hours) should be distilled
            previous = brainstorm_service.current(db, agent)
            home = brainstorm_service.conversation_home(db, agent, new_request=True)
            hint = brainstorm_service.left_behind_hint(db, previous, home)
            plan_service.log_event(db, "prompt", f"request to {agent.name}: {prompt.splitlines()[0][:140]}", agent,
                                   activity_id=None if home else agent.current_activity_id,
                                   payload={"prompt": prompt[:4000]}, brainstorm_id=home.id if home else None)
        context = "\n\n".join(filter(None, [plan_service.pending_notice(db, agent), hint]))

    elif event == "PreToolUse":
        tool_name = str(payload.get("tool_name") or "tool")
        hold = plan_service.hold_reason(db, agent)
        db.commit()
        if hold is not None and not _is_lineo_tool(tool_name):
            kind, reason = hold
            plan_service.log_event(db, "tool_denied", f"{agent.name} · {tool_name} blocked ({kind})", agent,
                                   activity_id=agent.current_activity_id)
            db.commit()
            if client == "claude":
                return {"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                                               "permissionDecisionReason": reason}}
            return {"decision": "block", "reason": reason}
        return {}

    elif event == "PostToolUse":
        tool_name = str(payload.get("tool_name") or "tool")
        if tool_name in TODO_TOOLS:
            todos = (payload.get("tool_input") or {}).get("todos")
            if isinstance(todos, list):
                plan_service.set_todos(db, agent, todos)
        elif not _is_lineo_tool(tool_name):
            plan_service.log_event(
                db, "tool_call", f"{agent.name} · {_tool_summary(tool_name, payload.get('tool_input'))}",
                agent, activity_id=agent.current_activity_id, payload={"tool_name": tool_name},
            )
        context = plan_service.pending_notice(db, agent)
        if tool_name in WORK_TOOLS and _needs_task_reminder(db, agent):
            plan_service.log_event(db, "task_reminder", f"{agent.name} reminded to put its work on the board", agent)
            context = "\n\n".join(filter(None, [context, (
                "[LINEO] You are changing files without a task on the board. Put this work on the board now: "
                "`join_task` if an open task matches it, otherwise `start_task`.\n\n"
                + plan_service.render_board(db, agent.workspace))]))

    elif event in ("Stop", "SubagentStop", "SessionEnd", "idle"):
        return _on_stop(db, agent, event, payload)

    db.commit()
    if not context:
        return {}
    if client == "claude" and event in CONTEXT_EVENTS:
        return {"hookSpecificOutput": {"hookEventName": event, "additionalContext": context}}
    return {"context": context}


def _waiting_for_human(db: Session, agent: Agent) -> bool:
    """The agent marked an activity blocked, or messaged the human after the last request: let it stop."""
    blocked = (
        db.query(Activity.id)
        .filter(Activity.assignee_agent_id == agent.id, Activity.status == "blocked",
                Activity.deleted_at_version.is_(None))
        .first()
    )
    if blocked:
        return True
    last = (
        db.query(AgentEvent.type)
        .filter(AgentEvent.agent_id == agent.id, AgentEvent.type.in_(("prompt", "message")))
        .order_by(AgentEvent.id.desc())
        .first()
    )
    return last is not None and last[0] == "message"


def _needs_task_reminder(db: Session, agent: Agent) -> bool:
    """True once per request when an agent without an open task starts changing files."""
    task = db.get(Task, agent.task_id) if agent.task_id else None
    if task is not None and task.status in plan_service.OPEN_TASK_STATUSES:
        return False
    last = (
        db.query(AgentEvent.type)
        .filter(AgentEvent.agent_id == agent.id, AgentEvent.type.in_(("prompt", "task_reminder", "session_start")))
        .order_by(AgentEvent.id.desc())
        .first()
    )
    return last is None or last[0] != "task_reminder"


def _on_stop(db: Session, agent: Agent, event: str, payload: dict) -> dict:
    """Keep an agent going while its task needs it; let it go otherwise."""
    already_blocked = bool(payload.get("stop_hook_active"))
    task = db.get(Task, agent.task_id) if agent.task_id else None
    reasons: list[str] = []

    hold = plan_service.hold_reason(db, agent)
    if hold is not None and hold[0] == "cancelled":
        # the human stopped the task: let the agent go and free it for new work
        agent.task_id = None
        agent.current_activity_id = None
        hold = None
        task = None

    if event != "SessionEnd":
        notice = plan_service.pending_notice(db, agent)
        if notice:
            reasons.append(notice)
        if hold is not None:
            # waiting for the human is never a reason to give up, even on a repeated stop
            reasons.append(hold[1])
        elif task is not None and task.status == "in_progress" and not already_blocked \
                and not _waiting_for_human(db, agent):
            own_open = (
                db.query(Activity)
                .filter(Activity.assignee_agent_id == agent.id, Activity.status == "in_progress",
                        Activity.deleted_at_version.is_(None))
                .all()
            )
            if own_open:
                titles = ", ".join(f"#{a.id} {a.title}" for a in own_open)
                reasons.append(f"You still own in-progress Lineo activities: {titles}. Call `complete_activity` "
                               "(or `update_activity` with status 'blocked' and a note) before stopping.")
            elif agent.parent_agent_id is None and plan_service.next_activity(db, task.id) is not None:
                reasons.append("Your Lineo task still has open activities. Continue with `next_activity`, "
                               "`finish_task` if the work is complete, or tell the human why you stop via "
                               "`send_message`.")
        if not reasons and not already_blocked and event == "Stop":
            # a long discussion nobody distilled: ask the agent once, while it still has it in context
            nudge = brainstorm_service.stop_nudge(db, agent)
            if nudge:
                reasons.append(nudge)

    if reasons:
        plan_service.log_event(db, "stop_blocked", f"{agent.name} was asked to continue", agent)
        db.commit()
        return {"decision": "block", "reason": "\n\n".join(reasons)}

    status = "done" if event in ("SubagentStop", "SessionEnd") else "idle"
    plan_service.set_agent_status(db, agent, status)
    plan_service.log_event(db, "agent_stop", f"{agent.name} {status}", agent)
    db.commit()
    return {}
