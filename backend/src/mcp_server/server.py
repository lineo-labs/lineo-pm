"""Lineo MCP server (Streamable HTTP, mounted on /mcp by the FastAPI app).

Agents identify themselves with `agent_key`: the hooks inject it at session
start, clients without hooks get one from `register_agent`. Every tool answer
ends with a [LINEO] notice when the human (or another agent) changed the task
or sent messages since the agent last looked, so even hook-less clients
follow mid-run edits.
"""

from __future__ import annotations

import time
import uuid
from collections.abc import Callable
from typing import TypeVar

import anyio
from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from src.db.database import SessionLocal
from src.db.models import Agent
from src.security import token_ok
from src.services import brainstorm_service, plan_service
from src.setup import setup

INSTRUCTIONS = """Lineo is the board where a human watches and steers you and your subagents.
Every piece of work is a TASK: join an open one that matches your request (join_task) or
create one (start_task, which also claims the first activity for you). A task is an ordered list
of ACTIVITIES: claim one before working on it (claim_activity), complete it with a short result
(complete_activity), add the ones you discover (add_activities), and finish the task with a
summary (finish_task, which also completes your open activities).
The human can edit activities, pause or stop the task, or message you at any time: when a tool
answer contains a [LINEO] notice, follow it. Activities marked CHECKPOINT need the human's
approval; when held, call wait_for_human and do nothing else until it says you can continue.
Pass your agent_key to every tool; if you don't have one, call register_agent first.
Lineo is also your memory: log_progress while you work, my_status to recall where you are,\nget_conversation to read the requests and replies behind any task. Conversation outside tasks\n(research, ideas) is a BRAINSTORM: note_ideas keeps what comes out of it, list_brainstorms finds it again."""

mcp = MCPServer("lineo", instructions=INSTRUCTIONS)

T = TypeVar("T")


def _run(fn: Callable[[Session], T]) -> T:
    db = SessionLocal()
    try:
        return fn(db)
    except plan_service.PlanError as exc:
        db.rollback()
        raise ToolError(exc.message) from exc
    finally:
        db.close()


def _with_notice(db: Session, agent: Agent, text: str) -> str:
    notice = plan_service.pending_notice(db, agent)
    hold = plan_service.hold_reason(db, agent)
    parts = [text]
    if notice:
        parts.append(notice)
    if hold is not None:
        parts.append(hold[1])
    return "\n\n".join(parts)


CHECKPOINT_HOLD = (
    "CHECKPOINT: activity #{id} '{title}' needs the human's approval before you start it. "
    "Do NOT start working on it and don't use other tools: call wait_for_human(activity_id={id}) now "
    "and keep calling it until it answers approved or rejected."
)


def _line(activity) -> str:
    line = f"#{activity.id} {activity.title} — {activity.status}"
    if activity.checkpoint and activity.status != "done":
        line += " ⚑ checkpoint" + (f" ({activity.approval_status})" if activity.approval_status
                                   else ", needs human approval")
    if activity.description:
        line += f"\n{activity.description}"
    if activity.result:
        line += f"\nResult: {activity.result}"
    return line


class NewActivity(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    description: str | None = None


# --------------------------------------------------------------------------- identity and board

@mcp.tool()
def register_agent(
    name: str = "agent",
    kind: str = "claude",
    workspace: str | None = None,
    parent_agent_key: str | None = None,
    agent_key: str | None = None,
) -> str:
    """Join Lineo (only needed if no [LINEO] context gave you an agent_key). Returns your key and the board."""

    def op(db: Session) -> str:
        key = agent_key or f"{kind}-{uuid.uuid4().hex[:12]}"
        agent = plan_service.upsert_agent(db, key, name, kind, parent_agent_key, workspace)
        plan_service.log_event(db, "session_start", f"{agent.name} joined Lineo", agent)
        db.commit()
        return f"agent_key: {agent.key}\n\n" + plan_service.render_board(db, agent.workspace)

    return _run(op)


@mcp.tool()
def list_tasks(
    agent_key: str,
    status: str = "open",
    workspace: str | None = None,
    branch: str | None = None,
    session: str | None = None,
    since: str | None = None,
    until: str | None = None,
) -> str:
    """Tasks on the board, newest first. By default only OPEN tasks of your workspace.

    status: 'open' (default), 'finished' (done and stopped), 'all', or a comma list of
    todo, in_progress, paused, done, cancelled. Finished tasks come with their summary.
    workspace: '*' for every workspace. branch / session: only tasks labelled with them
    (session='mine' for your own session). since / until: last update between these dates
    (YYYY-MM-DD or ISO datetime; a bare `until` date includes that day).
    """

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        where = None if workspace == "*" else (workspace or agent.workspace)
        statuses = plan_service.parse_statuses(status)
        start, end = plan_service.parse_day(since), plan_service.parse_day(until, end=True)
        who = plan_service.root_session(db, agent) if session == "mine" else session
        db.commit()
        return plan_service.render_board(db, where, branch=branch, statuses=statuses, session=who,
                                         since=start, until=end)

    return _run(op)


@mcp.tool()
def start_task(agent_key: str, title: str, description: str | None = None,
               activities: list[NewActivity] | None = None, claim_first: bool = True, force: bool = False,
               brainstorm_id: int | None = None) -> str:
    """Put new work on the board: create a task (you own it) with its first activities.

    `brainstorm_id` says which brainstorm the work comes out of, when the human names one (otherwise
    the task is linked automatically to the discussion its request belonged to, if any).

    By default the first activity is claimed for you, so you can start right away.
    If an open task of your workspace looks like the same work, nothing is created and
    you get the candidates: join_task one of them, or call again with force=True.
    """

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        if brainstorm_id is not None:
            brainstorm_service.get(db, brainstorm_id)  # fail before creating anything
        if not force:
            similar = plan_service.similar_tasks(db, title, agent.workspace, include_done=True,
                                                   description=description, branch=agent.branch)
            if similar:
                return ("Not created: these tasks look like the same work:\n"
                        + "\n".join(f"- #{t.id} {t.title} — "
                                     + ("finished, join_task reopens and continues it" if t.status == "done"
                                        else t.status) for t in similar[:3])
                        + "\nIf it is the same work, call join_task with its id (it resumes where it stopped). "
                        "If it is different, call start_task again with force=True.")
        task = plan_service.create_task(db, title, description, agent=agent,
                                        activities=[a.model_dump() for a in activities or []])
        if brainstorm_id is not None:
            brainstorm_service.link_task(db, task, brainstorm_id, agent)
        text = "Task started.\n" + plan_service.render_task(db, task)
        first = plan_service.next_activity(db, task.id) if claim_first else None
        if first is None:
            return text + "\n\nClaim an activity with claim_activity before working on it."
        first = plan_service.claim_activity(db, agent, first.id)
        db.refresh(agent)
        agent.last_seen_version = plan_service.get_task(db, task.id).version
        db.commit()
        if first.approval_status == "pending" and first.assignee_agent_id != agent.id:
            return text + "\n\n" + CHECKPOINT_HOLD.format(id=first.id, title=first.title)
        return text + f"\n\nYou are on #{first.id} {first.title} (claimed for you)."

    return _run(op)


@mcp.tool()
def join_task(agent_key: str, task_id: int) -> str:
    """Work on an existing task from the board: one the human wrote, one to resume from another session,
    or a finished one to extend (it is reopened; tasks stopped by the human stay closed).

    Activities left in progress by sessions that are no longer active are taken over by you,
    and you get where the work stopped (notes, results, open to-dos, last requests).
    """

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        task = plan_service.join_task(db, agent, task_id)
        db.refresh(agent)
        text = "Joined.\n" + plan_service.render_task(db, task)
        resume = plan_service.render_resume(db, agent, task)
        return f"{text}\n\n{resume}" if resume else text

    return _run(op)


@mcp.tool()
def get_task(agent_key: str, task_id: int | None = None) -> str:
    """Show a task with all its activities, status and owners (yours by default)."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        target = task_id or agent.task_id
        if target is None:
            raise plan_service.PlanError("You are not on a task: pass task_id, or start_task / join_task")
        task = plan_service.get_task(db, target)
        if task.id == agent.task_id:
            agent.last_seen_version = task.version
        db.commit()
        text = plan_service.render_task(db, task)
        sessions = plan_service.task_sessions(db, task)
        if len(sessions) > 1 or (sessions and sessions[0]["session"] != plan_service.root_session(db, agent)):
            text += "\n" + plan_service.render_sessions(sessions)
        return _with_notice(db, agent, text)

    return _run(op)


@mcp.tool()
def finish_task(agent_key: str, summary: str, force: bool = False) -> str:
    """Mark your task as done with a summary for the human (your in-progress activities are completed with it).

    If other activities are still open the task is not closed and you get the list: complete the ones
    you did (complete_activity), remove the ones no longer needed (remove_activity), or call again
    with force=True and say in the summary why they stay open.
    """

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        remaining = plan_service.unfinished_activities(db, agent)
        if remaining and not force:
            return ("Not finished: these activities are still open:\n"
                    + "\n".join(f"- #{a.id} {a.title} — {a.status}"
                                 + (" (waiting for human approval)" if a.approval_status == "pending" else "")
                                 for a in remaining)
                    + "\nComplete the ones you did (complete_activity), remove the ones no longer needed "
                    "(remove_activity), or call finish_task again with force=True and explain in the summary "
                    "why they stay open.")
        task = plan_service.finish_task(db, agent, summary, force=force)
        return f"Task #{task.id} '{task.title}' finished."

    return _run(op)


# --------------------------------------------------------------------------- activities

@mcp.tool()
def next_activity(agent_key: str) -> str:
    """The first activity of your task that is still todo and unclaimed (not claimed for you)."""

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        activity = plan_service.next_activity(db, agent.task_id)
        text = ("No free activities left. If the work is complete, call finish_task."
                if activity is None else "Next free activity:\n" + _line(activity))
        return _with_notice(db, agent, text)

    return _run(op)


@mcp.tool()
def claim_activity(agent_key: str, activity_id: int) -> str:
    """Take ownership of an activity and mark it in progress. Fails if another agent owns it."""

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        activity = plan_service.claim_activity(db, agent, activity_id)
        if activity.approval_status == "pending" and activity.assignee_agent_id != agent.id:
            return CHECKPOINT_HOLD.format(id=activity.id, title=activity.title)
        text = "Claimed:\n" + plan_service.render_activity_detail(db, activity)
        handover = plan_service.render_handover(db, activity)
        if handover:
            text += "\n\n" + handover
        text += "\n\nLog progress with log_progress as you go; finish with complete_activity."
        return _with_notice(db, agent, text)

    return _run(op)


@mcp.tool()
def update_activity(agent_key: str, activity_id: int, status: str | None = None, note: str | None = None) -> str:
    """Report on an activity: set status (todo, in_progress, blocked, done) and/or leave a note."""

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        activity = plan_service.get_activity(db, activity_id, agent.task_id)
        if status:
            plan_service.edit_activity(db, activity, {"status": status}, agent=agent, commit=False, log=False)
        summary = (f"{agent.name} → '{activity.title}'" + (f" [{status}]" if status else "")
                   + (f": {note}" if note else ""))
        plan_service.log_event(db, "task_status" if status else "note", summary, agent, activity.task_id,
                               activity.id, {"status": status, "note": note})
        db.commit()
        db.refresh(activity)
        return _with_notice(db, agent, "Updated:\n" + _line(activity))

    return _run(op)


@mcp.tool()
def complete_activity(agent_key: str, activity_id: int, result: str) -> str:
    """Mark an activity as done with a short summary of the outcome."""

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        activity = plan_service.complete_activity(db, agent, activity_id, result)
        upcoming = plan_service.next_activity(db, agent.task_id)
        text = "Completed:\n" + _line(activity)
        text += ("\n\nNext free activity:\n" + _line(upcoming) if upcoming
                 else "\n\nNo free activities left. If the work is complete, call finish_task.")
        return _with_notice(db, agent, text)

    return _run(op)


@mcp.tool()
def add_activities(agent_key: str, activities: list[NewActivity], after_activity_id: int | None = None) -> str:
    """Add activities to your task, in order, after `after_activity_id` (or at the end)."""

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        anchor = after_activity_id
        created = []
        for item in activities:
            activity = plan_service.create_activity(db, agent.task_id, item.title, item.description, anchor,
                                                    agent=agent)
            created.append(activity)
            anchor = activity.id
        return _with_notice(db, agent, "Added:\n" + "\n".join(f"#{a.id} {a.title}" for a in created))

    return _run(op)


@mcp.tool()
def remove_activity(agent_key: str, activity_id: int, reason: str) -> str:
    """Remove an activity of your task that is no longer needed; the reason is shown to the human."""

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        activity = plan_service.get_activity(db, activity_id, agent.task_id)
        if activity.assignee_agent_id not in (None, agent.id):
            raise plan_service.Conflict(f"Activity {activity_id} is owned by another agent")
        plan_service.log_event(db, "note", f"{agent.name} · #{activity.id}: removed — {reason}", agent,
                               activity.task_id, activity.id, {"note": f"removed: {reason}"})
        plan_service.delete_activity(db, activity, agent=agent)
        return _with_notice(db, agent, f"Removed #{activity_id}.")

    return _run(op)


@mcp.tool()
def get_activity(agent_key: str, activity_id: int) -> str:
    """Details of an activity: instructions, the notes agents left on it and its result."""

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        activity = plan_service.get_activity(db, activity_id, agent.task_id)
        db.commit()
        return _with_notice(db, agent, plan_service.render_activity_detail(db, activity))

    return _run(op)


@mcp.tool()
def get_conversation(agent_key: str, task_id: int | None = None, activity_id: int | None = None,
                     thinking: bool = False) -> str:
    """The session conversation behind a task or one of its activities: the human's requests and the
    agents' replies (reasoning too with thinking=True). Use it to recover why past work was done that way.
    Any task, open or finished (yours by default); activity_id narrows it to one activity."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        activity = plan_service.get_activity(db, activity_id) if activity_id else None
        target = activity.task_id if activity else (task_id or agent.task_id)
        if target is None:
            raise plan_service.PlanError("You are not on a task: pass task_id or activity_id")
        task = plan_service.get_task(db, target)
        events = plan_service.conversation(db, task.id, activity.id if activity else None, thinking)
        db.commit()
        return _with_notice(db, agent, plan_service.render_conversation(db, task, events, activity))

    return _run(op)


class NewNote(BaseModel):
    kind: str = Field("idea", description="idea, decision, question or reference")
    text: str = Field(..., min_length=1)


@mcp.tool()
def note_ideas(agent_key: str, notes: list[NewNote] | None = None, title: str | None = None) -> str:
    """While you explore a topic with the human outside a task (research, ideas, taking stock), note what
    is worth keeping: ideas, decisions, open questions, references (links, papers, files). `title` names
    the brainstorm once its topic is clear. The conversation itself is filed automatically."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        brainstorm = brainstorm_service.note_for_agent(db, agent, [n.model_dump() for n in notes or []], title)
        return _with_notice(db, agent, "Noted.\n" + brainstorm_service.render(db, brainstorm))

    return _run(op)


@mcp.tool()
def list_brainstorms(agent_key: str, query: str | None = None, workspace: str | None = None,
                     since: str | None = None) -> str:
    """Earlier brainstorms (conversations outside tasks) with their first notes, newest first.
    `query` finds the ones about a topic; workspace '*' for all; since: YYYY-MM-DD."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        where = None if workspace == "*" else (workspace or agent.workspace)
        items = brainstorm_service.listing(db, where, query, plan_service.parse_day(since))
        db.commit()
        return brainstorm_service.render_list(db, items)

    return _run(op)


@mcp.tool()
def get_brainstorm(agent_key: str, brainstorm_id: int | None = None, conversation: bool = False,
                   thinking: bool = False) -> str:
    """A brainstorm's notes and the tasks that came out of it (your current one by default);
    conversation=True adds the requests and replies."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        brainstorm = (brainstorm_service.get(db, brainstorm_id) if brainstorm_id
                      else brainstorm_service.current(db, agent))
        if brainstorm is None:
            raise plan_service.PlanError("No current brainstorm: pass brainstorm_id (see list_brainstorms)")
        db.commit()
        return brainstorm_service.render(db, brainstorm, conversation, thinking)

    return _run(op)


@mcp.tool()
def link_brainstorm(agent_key: str, brainstorm_id: int | None, task_id: int | None = None) -> str:
    """Link a task (yours by default) to the brainstorm it came out of, when the human tells you which one;
    brainstorm_id=None unlinks it."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        target = task_id or agent.task_id
        if target is None:
            raise plan_service.PlanError("You are not on a task: pass task_id")
        task = brainstorm_service.link_task(db, plan_service.get_task(db, target), brainstorm_id, agent)
        if task.brainstorm_id is None:
            return _with_notice(db, agent, f"Task #{task.id} '{task.title}' is no longer linked to a brainstorm.")
        brainstorm = brainstorm_service.get(db, task.brainstorm_id)
        return _with_notice(db, agent, f"Task #{task.id} '{task.title}' now comes out of brainstorm "
                                       f"#{brainstorm.id} {brainstorm_service.title_of(brainstorm)}.")

    return _run(op)


@mcp.tool()
def join_brainstorm(agent_key: str, brainstorm_id: int) -> str:
    """Resume an earlier brainstorm ("let's pick up the discussion on X"): you get its notes, and the
    conversation from now on (outside tasks) is added to it."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        brainstorm = brainstorm_service.join(db, agent, brainstorm_id)
        return "Joined.\n" + brainstorm_service.render(db, brainstorm)

    return _run(op)


@mcp.tool()
def log_progress(agent_key: str, note: str, activity_id: int | None = None) -> str:
    """Write a short progress note on your current activity (what you did, what's next, caveats).

    Notes are your working memory: you get them back from my_status and get_activity,
    e.g. after your context is compacted, and the human sees them live.
    """

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        target = activity_id or agent.current_activity_id
        if target is None:
            raise plan_service.PlanError("No current activity: pass activity_id or claim one first")
        activity = plan_service.get_activity(db, target, agent.task_id)
        plan_service.log_event(db, "note", f"{agent.name} · #{activity.id}: {note}", agent, activity.task_id,
                               activity.id, {"note": note})
        db.commit()
        return _with_notice(db, agent, f"Noted on #{activity.id}.")

    return _run(op)


@mcp.tool()
def my_status(agent_key: str) -> str:
    """Where you are: your task, current activity with its notes, holds, completed work, your to-do list."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        db.commit()
        status = plan_service.render_agent_status(db, agent)
        notice = plan_service.pending_notice(db, agent)
        return f"{status}\n\n{notice}" if notice else status

    return _run(op)


# --------------------------------------------------------------------------- waiting for the human

WAIT_SLICE_SECONDS = 240


@mcp.tool()
async def wait_for_human(agent_key: str, activity_id: int | None = None) -> str:
    """Wait while the human holds you: a paused task, or a CHECKPOINT activity you claimed (pass its id).

    Blocks for up to a few minutes. If it answers "still waiting", call it again.
    """
    deadline = time.monotonic() + WAIT_SLICE_SECONDS

    def check() -> tuple[bool, str]:
        def op(db: Session) -> tuple[bool, str]:
            db.expire_all()
            agent = plan_service.require_agent(db, agent_key)
            hold = plan_service.hold_reason(db, agent)
            if hold is not None and hold[0] == "cancelled":
                return True, hold[1]
            if hold is not None and (hold[0] == "paused" or activity_id is None):
                return False, ""
            if activity_id is not None:
                outcome, activity = plan_service.approval_outcome(db, agent, activity_id)
                db.commit()
                if outcome == "pending":
                    return False, ""
                if outcome == "approved":
                    return True, _with_notice(db, agent, "APPROVED by the human. The activity is yours and in "
                                              "progress:\n" + _line(activity))
                if outcome == "rejected":
                    note = f"\nHuman's note: {activity.approval_note}" if activity.approval_note else ""
                    return True, _with_notice(db, agent, f"REJECTED by the human: don't start #{activity.id} "
                                              f"{activity.title}.{note}\nRe-read the task (get_task) and follow "
                                              "the human's indications.")
                if outcome == "lifted":
                    return True, "The human removed the checkpoint: call claim_activity again to start it."
                if outcome == "removed":
                    return True, _with_notice(db, agent, "The human removed this activity. Re-read the task.")
            db.commit()
            return True, _with_notice(db, agent, "You can continue: the human released the hold.")

        return _run(op)

    while True:
        done, text = await anyio.to_thread.run_sync(check)
        if done:
            return text
        if time.monotonic() >= deadline:
            what = f"activity #{activity_id}" if activity_id else "your task"
            return (f"Still waiting for the human on {what}. Call wait_for_human again; "
                    "don't do anything else meanwhile.")
        await anyio.sleep(2)


# --------------------------------------------------------------------------- coordination

@mcp.tool()
def send_message(agent_key: str, body: str, to_agent_key: str | None = None, activity_id: int | None = None) -> str:
    """Message the human and the other agents on your task, or one agent (`to_agent_key`)."""

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        to_id = None
        if to_agent_key:
            target = db.query(Agent).filter(Agent.key == to_agent_key).first()
            if target is None:
                raise plan_service.NotFound(f"Unknown agent '{to_agent_key}'")
            to_id = target.id
        plan_service.send_message(db, agent.task_id, body, sender=agent, to_agent_id=to_id, activity_id=activity_id)
        return _with_notice(db, agent, "Sent.")

    return _run(op)


@mcp.tool()
def read_messages(agent_key: str) -> str:
    """Read your unread messages (from the human and the other agents) and any task changes."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        return plan_service.pending_notice(db, agent) or "Nothing new."

    return _run(op)


@mcp.tool()
def list_agents(agent_key: str) -> str:
    """List the agents on your task, with their keys and current activity."""

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        agents = db.query(Agent).filter(Agent.task_id == agent.task_id).order_by(Agent.id).all()
        by_id = {a.id: a for a in agents}
        lines = []
        for a in agents:
            parent = f" (sub of {by_id[a.parent_agent_id].name})" if a.parent_agent_id in by_id else ""
            current = f" on #{a.current_activity_id}" if a.current_activity_id else ""
            me = " ← you" if a.id == agent.id else ""
            lines.append(f"{a.key} · {a.name}{parent} · {a.status}{current}{me}")
        db.commit()
        return "\n".join(lines)

    return _run(op)


@mcp.tool()
def get_changes(agent_key: str, since_version: int) -> str:
    """List what changed in your task's activities after `since_version`."""

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        task = plan_service.get_task(db, agent.task_id)
        changes = plan_service.changes_since(db, task.id, since_version)
        if not any(changes.values()):
            return f"No changes since version {since_version} (current {task.version})."
        return plan_service.render_changes(changes) + f"\n(current version {task.version})"

    return _run(op)


class _TokenGuard:
    """ASGI wrapper enforcing LINEO_TOKEN on the MCP endpoint."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            headers = {k.decode().lower(): v.decode() for k, v in scope.get("headers", [])}
            if not token_ok(headers.get("authorization"), headers.get("x-lineo-token")):
                await send({"type": "http.response.start", "status": 401,
                            "headers": [(b"content-type", b"application/json")]})
                await send({"type": "http.response.body", "body": b'{"detail":"Invalid or missing Lineo token"}'})
                return
        await self.app(scope, receive, send)


def build_mcp_app():
    """Return the ASGI app serving MCP on /mcp (call once; run `mcp.session_manager.run()` in lifespan)."""
    hosts = [h.strip() for h in setup.MCP_ALLOWED_HOSTS.split(",") if h.strip()]
    security = TransportSecuritySettings(
        enable_dns_rebinding_protection="*" not in hosts,
        allowed_hosts=hosts,
        allowed_origins=[o.strip() for o in setup.CORS_ORIGINS.split(",") if o.strip()]
        + ["http://127.0.0.1:*", "http://localhost:*"],
    )
    app = mcp.streamable_http_app(streamable_http_path="/mcp", stateless_http=True, transport_security=security)
    return _TokenGuard(app)
