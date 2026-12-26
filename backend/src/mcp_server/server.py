"""Lineo MCP server (Streamable HTTP, mounted on /mcp by the FastAPI app).

Agents identify themselves with `agent_key`: the hooks inject it at session
start, clients without hooks get one from `register_agent`. Every tool answer
ends with a [LINEO] notice when the human (or another agent) changed the task
or sent messages since the agent last looked, so even hook-less clients
follow mid-run edits.
"""

from __future__ import annotations

import functools
import inspect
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
from src.services import brainstorm_service, knowledge_service, map_service, plan_service, thread_service, usage_service
from src.setup import setup

# Every session of every client pays for this text, on top of the rules it gets at session start: it only
# says where they are.
INSTRUCTIONS = """Lineo is this project's memory and board, shared by its agents and the human.
Your agent_key, the rules and the project map come with the first message of the session ("LINEO is ...").
If you did not get them, call register_agent: it returns all three. Pass agent_key to every tool.
When a tool answer contains a [LINEO] notice, follow it."""

mcp = MCPServer("lineo", instructions=INSTRUCTIONS)

T = TypeVar("T")


def _track(name: str, arguments: dict, result) -> None:
    """Lineo's share of the tokens: what the agent wrote to the tool and what it read back."""
    key = arguments.get("agent_key")
    if not key or not isinstance(result, str):
        return
    db = SessionLocal()
    try:
        agent = db.query(Agent).filter(Agent.key == key).first()
        usage_service.track_tool(db, agent, name, arguments, result)
    except Exception:  # measuring must never break a tool
        db.rollback()
    finally:
        db.close()


def lineo_tool(fn):
    """Register an MCP tool whose calls are measured (arguments and result, as estimated tokens)."""
    signature = inspect.signature(fn)

    def arguments(args, kwargs) -> dict:
        try:
            return dict(signature.bind_partial(*args, **kwargs).arguments)
        except TypeError:
            return dict(kwargs)

    if inspect.iscoroutinefunction(fn):
        @functools.wraps(fn)
        async def measured_async(*args, **kwargs):
            result = await fn(*args, **kwargs)
            _track(fn.__name__, arguments(args, kwargs), result)
            return result

        return mcp.tool()(measured_async)

    @functools.wraps(fn)
    def measured(*args, **kwargs):
        result = fn(*args, **kwargs)
        _track(fn.__name__, arguments(args, kwargs), result)
        return result

    return mcp.tool()(measured)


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


def _changed(head: str, changes: list[str]) -> str:
    """The answer to a write: what it did, with the ids it created. The rest the agent just wrote, or can open."""
    return f"{head}: {'; '.join(changes)}." if changes else f"{head}: nothing changed."


def _ids(items) -> str:
    return ", ".join(f"#{i.id} {i.kind}" for i in items)


def _line(activity) -> str:
    line = f"#{activity.id} {activity.title} — {activity.status}"
    if activity.description:
        line += f"\n{activity.description}"
    if activity.result:
        line += f"\nResult: {activity.result}"
    return line


class NewActivity(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    description: str | None = None


# --------------------------------------------------------------------------- identity and board

@lineo_tool
def register_agent(
    name: str = "agent",
    kind: str = "claude",
    workspace: str | None = None,
    parent_agent_key: str | None = None,
    agent_key: str | None = None,
) -> str:
    """Join Lineo (only needed if no [LINEO] context gave you an agent_key). Returns your key, the rules
    and the project map."""

    def op(db: Session) -> str:
        key = agent_key or f"{kind}-{uuid.uuid4().hex[:12]}"
        agent = plan_service.upsert_agent(db, key, name, kind, parent_agent_key, workspace)
        plan_service.log_event(db, "session_start", f"{agent.name} joined Lineo", agent)
        db.commit()
        return f"agent_key: {agent.key}\n\n{map_service.rules(agent)}\n\n" + map_service.render_map(db, agent.workspace)

    return _run(op)


@lineo_tool
def open_item(agent_key: str, ref: str | None = None, conversation: bool = False, thinking: bool = False) -> str:
    """Open anything by its reference: t12 task, a40 activity, th3 thread, b28 brainstorm, p11 knowledge page.
    Without ref: your task, or your current brainstorm; 't', 'th' or 'b' alone: your current one.
    conversation=True adds the messages behind a task, activity or brainstorm: the why (thinking=True: reasoning too)."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        text = map_service.open_item(db, ref, conversation, thinking, agent)
        db.commit()
        return _with_notice(db, agent, text)

    return _run(op)


@lineo_tool
def search(
    agent_key: str,
    query: str | None = None,
    kind: str = "all",
    status: str | None = None,
    workspace: str | None = None,
    branch: str | None = None,
    session: str | None = None,
    since: str | None = None,
    until: str | None = None,
) -> str:
    """Find work and knowledge about `query`, or list it without one. kind: all, tasks, threads, brainstorms, pages.

    status: for tasks open, finished, all or a comma list of todo, in_progress, paused, done, cancelled; for
    threads all or a comma list of active, paused, done, dropped. Default: what is open, or any with a query.
    workspace: '*' for every workspace. since / until: last update (YYYY-MM-DD or ISO datetime, day included).
    branch / session ('mine' for yours): tasks only.
    """

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        where = None if workspace == "*" else (workspace or agent.workspace)
        who = plan_service.root_session(db, agent) if session == "mine" else session
        text = map_service.search(db, where, query, kind, status, branch, who,
                                  plan_service.parse_day(since), plan_service.parse_day(until, end=True))
        db.commit()
        return _with_notice(db, agent, text)

    return _run(op)


@lineo_tool
def describe_project(agent_key: str, about: str) -> str:
    """Write what this project is, in one or two sentences: the first line of the map every session gets.
    Do it when the map says it is missing and you know the project, or when it is no longer true."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        project = map_service.describe(db, agent.workspace, about, agent)
        return _with_notice(db, agent, f"Project '{project.workspace}': {project.about}")

    return _run(op)


@lineo_tool
def start_task(agent_key: str, title: str, description: str | None = None,
               activities: list[NewActivity] | None = None, claim_first: bool = True, force: bool = False,
               brainstorm_id: int | None = None, thread_id: int | None = None) -> str:
    """Put new work on the board: create a task (you own it) with its first activities.

    `brainstorm_id` says which brainstorm the work comes out of, when the human names one (otherwise
    the task is linked automatically to the discussion its request belonged to, if any).
    `thread_id` puts it on a thread (a line of work); you then get the thread's goal and other tasks.

    By default the first activity is claimed for you, so you can start right away.
    If an open task of your workspace looks like the same work, nothing is created and
    you get the candidates: join_task one of them, or call again with force=True.
    """

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        plan_service.require_not_held(db, agent, leaving=True)
        if brainstorm_id is not None:
            brainstorm_service.get(db, brainstorm_id)  # fail before creating anything
        if thread_id is not None:
            thread_service.get(db, thread_id)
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
        if thread_id is not None:
            thread_service.add_task(db, thread_service.get(db, thread_id), task, agent)
        text = "Task started.\n" + plan_service.render_task(db, task)
        extra = [thread_service.context_for(db, task) or thread_service.suggestion(db, task),
                 knowledge_service.context_for(db, task),
                 brainstorm_service.task_hint(db, plan_service.get_task(db, task.id))]
        if any(extra):
            text += "\n\n" + "\n\n".join(e for e in extra if e)
        first = plan_service.next_activity(db, task.id) if claim_first else None
        if first is None:
            return text + "\n\nClaim an activity with claim_activity before working on it."
        first = plan_service.claim_activity(db, agent, first.id)
        db.refresh(agent)
        agent.last_seen_version = plan_service.get_task(db, task.id).version
        db.commit()
        return text + f"\n\nYou are on #{first.id} {first.title} (claimed for you)."

    return _run(op)


@lineo_tool
def join_task(agent_key: str, task_id: int) -> str:
    """Work on an existing task from the board: one the human wrote, one to resume from another session,
    or a finished one to extend (it is reopened; tasks stopped by the human stay closed).

    Activities left in progress by sessions that are no longer active are taken over by you,
    and you get where the work stopped (notes, results, open to-dos, last requests).
    """

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        if task_id != agent.task_id:
            plan_service.require_not_held(db, agent, leaving=True)
        task = plan_service.join_task(db, agent, task_id)
        db.refresh(agent)
        text = "Joined.\n" + plan_service.render_task(db, task)
        for extra in (thread_service.context_for(db, task), knowledge_service.context_for(db, task)):
            if extra:
                text += "\n\n" + extra
        resume = plan_service.render_resume(db, agent, task)
        return f"{text}\n\n{resume}" if resume else text

    return _run(op)


@lineo_tool
def update_task(agent_key: str, task_id: int | None = None, thread_id: int | None = None,
                brainstorm_id: int | None = None) -> str:
    """Link a task (yours by default): `thread_id` puts it on a thread (you get the thread's context),
    `brainstorm_id` says which brainstorm it came out of, when the human tells you. 0 takes the link off."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        target = task_id or agent.task_id
        if target is None:
            raise plan_service.PlanError("You are not on a task: pass task_id")
        if thread_id is None and brainstorm_id is None:
            raise plan_service.PlanError("Nothing to change: pass thread_id and/or brainstorm_id (0 takes it off)")
        task = plan_service.get_task(db, target)
        # both must exist before either link changes
        if thread_id:
            thread_service.get(db, thread_id)
        if brainstorm_id:
            brainstorm_service.get(db, brainstorm_id)
        out = []
        if brainstorm_id is not None:
            task = brainstorm_service.link_task(db, task, brainstorm_id or None, agent)
            if brainstorm_id:
                source = brainstorm_service.get(db, brainstorm_id)
                out.append(f"Task #{task.id} '{task.title}' now comes out of brainstorm "
                           f"#{source.id} {brainstorm_service.title_of(source)}.")
            else:
                out.append(f"Task #{task.id} '{task.title}' is no longer linked to a brainstorm.")
        if thread_id is not None:
            task = thread_service.set_thread(db, task, thread_id or None, agent)
            out.append(thread_service.context_for(db, task) if thread_id
                       else f"Task #{task.id} '{task.title}' is off any thread.")
        return _with_notice(db, agent, "\n\n".join(out))

    return _run(op)


@lineo_tool
def finish_task(agent_key: str, summary: str, force: bool = False) -> str:
    """Mark your task as done with a summary for the human (your in-progress activities are completed with it).

    If other activities are still open the task is not closed and you get the list: complete the ones
    you did (complete_activity), remove the ones no longer needed (update_activity, status 'removed'), or call again
    with force=True and say in the summary why they stay open.
    """

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        plan_service.require_not_held(db, agent)
        remaining = plan_service.unfinished_activities(db, agent)
        if remaining and not force:
            return ("Not finished: these activities are still open:\n"
                    + "\n".join(f"- #{a.id} {a.title} — {a.status}" for a in remaining)
                    + "\nComplete the ones you did (complete_activity), remove the ones no longer needed "
                    "(update_activity, status 'removed'), or call finish_task again with force=True and explain in the summary "
                    "why they stay open.")
        task = plan_service.finish_task(db, agent, summary, force=force)
        reminders = [thread_service.finish_reminder(db, task), knowledge_service.finish_reminder(db, task)]
        return f"Task #{task.id} '{task.title}' finished." + "".join(f"\n\n{r}" for r in reminders if r)

    return _run(op)


# --------------------------------------------------------------------------- activities

@lineo_tool
def claim_activity(agent_key: str, activity_id: int | None = None) -> str:
    """Take ownership of an activity and mark it in progress: the first free one of your task without an id.
    Fails if another agent owns it."""

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        plan_service.require_not_held(db, agent)
        activity = (plan_service.claim_activity(db, agent, activity_id) if activity_id is not None
                    else plan_service.claim_next(db, agent))
        if activity is None:
            return _with_notice(db, agent, "No free activities left. If the work is complete, call finish_task.")
        text = "Claimed:\n" + plan_service.render_activity_detail(db, activity)
        handover = plan_service.render_handover(db, activity)
        if handover:
            text += "\n\n" + handover
        text += "\n\nLog progress with log_progress as you go; finish with complete_activity."
        return _with_notice(db, agent, text)

    return _run(op)


@lineo_tool
def update_activity(agent_key: str, activity_id: int, status: str | None = None, note: str | None = None) -> str:
    """Report on an activity: set status (todo, in_progress, blocked, done) and/or leave a note.
    status 'removed' takes it off the task when it is no longer needed: say why in the note, the human sees it."""

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        activity = plan_service.get_activity(db, activity_id, agent.task_id)
        if status == "removed":
            if not (note or "").strip():
                raise plan_service.PlanError("Say in the note why the activity is no longer needed")
            if activity.assignee_agent_id not in (None, agent.id):
                raise plan_service.Conflict(f"Activity {activity_id} is owned by another agent")
            plan_service.log_event(db, "note", f"{agent.name} · #{activity.id}: removed — {note}", agent,
                                   activity.task_id, activity.id, {"note": f"removed: {note}"})
            plan_service.delete_activity(db, activity, agent=agent)
            return _with_notice(db, agent, f"Removed #{activity_id}.")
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


@lineo_tool
def complete_activity(agent_key: str, activity_id: int, result: str, claim_next: bool = True) -> str:
    """Mark an activity as done with a short summary of the outcome; the next free one is claimed for you.
    claim_next=False if you stop here or the next must wait (e.g. for the human's go-ahead). Subagents
    never get one: they work on what they were given."""

    def op(db: Session) -> str:
        agent = plan_service.require_task_agent(db, agent_key)
        activity = plan_service.complete_activity(db, agent, activity_id, result)
        text = f"Completed #{activity.id}."
        busy = agent.current_activity_id is not None or plan_service.hold_reason(db, agent) is not None
        if claim_next and agent.parent_agent_id is None and not busy:
            claimed = plan_service.claim_next(db, agent, auto=True)
            if claimed:
                return _with_notice(db, agent, f"{text} Now on (claimed for you):\n"
                                    + plan_service.render_activity_detail(db, claimed))
        upcoming = plan_service.next_activity(db, agent.task_id)
        text += (" Next free activity:\n" + _line(upcoming) if upcoming
                 else " No free activities left. If the work is complete, call finish_task.")
        return _with_notice(db, agent, text)

    return _run(op)


@lineo_tool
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


class NewNote(BaseModel):
    kind: str = Field("idea", description="idea, decision, question or reference")
    text: str = Field(..., min_length=1)


@lineo_tool
def note_ideas(agent_key: str, notes: list[NewNote] | None = None, title: str | None = None,
               summary: str | None = None, resolve: list[int] | None = None, supersede: list[int] | None = None,
               brainstorm_id: int | None = None) -> str:
    """Keep and DISTILL what comes out of a discussion outside tasks (research, ideas, taking stock):
    `notes` adds ideas, decisions, open questions, references (links, papers, files); `resolve` closes
    questions that got their answer (note ids), `supersede` marks ideas overtaken by a decision; `summary`
    says where the discussion is (2-4 lines). Notes are valid at once. Your session's current brainstorm
    by default (started, with the latest request, if there is none), or `brainstorm_id` (e.g. when Lineo
    asks you to distill one). `title` names it once the topic is clear. The conversation is filed with it."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        brainstorm, added = brainstorm_service.note_for_agent(db, agent, [n.model_dump() for n in notes or []],
                                                              title, summary, resolve, supersede, brainstorm_id)
        changes = [f"added {_ids(added)}"] if added else []
        for ids, verb in ((resolve, "answered"), (supersede, "superseded")):
            if ids:
                changes.append(f"{verb} " + ", ".join(f"#{i}" for i in ids))
        changes += [what for what, value in (("title saved", title), ("summary saved", summary)) if value]
        head = f"BRAINSTORM #{brainstorm.id} {brainstorm_service.title_of(brainstorm)}"
        return _with_notice(db, agent, _changed(head, changes))

    return _run(op)


@lineo_tool
def open_brainstorm(agent_key: str, topic: str | None = None, brainstorm_id: int | None = None) -> str:
    """The human asked to keep this conversation (`/brainstorm [topic]`): it is filed under a new
    brainstorm from their request on, until another one opens, you start work on a task, or it idles.
    With a `topic` you also get earlier discussions: if one of them is the same topic, call again with its
    `brainstorm_id` to resume it (also for "let's pick up the discussion on X"): you get its notes and the
    conversation moves there. Then title it and keep notes with note_ideas."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        if brainstorm_id is not None:
            joined = brainstorm_service.join(db, agent, brainstorm_id)
            return _with_notice(db, agent, "Joined.\n" + brainstorm_service.render(db, joined))
        brainstorm, found, left = brainstorm_service.open_for_agent(db, agent, topic)
        return _with_notice(db, agent, brainstorm_service.render_opened(db, brainstorm, found, left))

    return _run(op)


class NewThreadNote(BaseModel):
    kind: str = Field("question", description="question or decision")
    text: str = Field(..., min_length=1)


@lineo_tool
def start_thread(agent_key: str, title: str, goal: str | None = None, task_ids: list[int] | None = None,
                 brainstorm_id: int | None = None, planned: list[NewActivity] | None = None) -> str:
    """Open a THREAD: a line of work toward a goal that spans several tasks (e.g. "make Lineo a memory").
    `task_ids` puts existing tasks on it, `planned` adds tasks still to do, `brainstorm_id` a discussion
    that feeds it. Open one when the human asks, or when work clearly grows beyond one task."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        thread = thread_service.create(db, title, goal, agent=agent, task_ids=task_ids, brainstorm_id=brainstorm_id)
        if planned:
            thread_service.plan(db, thread, [p.model_dump() for p in planned], agent)
        line = ", ".join(f"#{t.id} {t.title} ({t.status})" for t in thread_service.tasks_of(db, thread.id))
        return _with_notice(db, agent, f"THREAD #{thread.id} {thread.title} started. The line: {line or 'no tasks yet'}.")

    return _run(op)


@lineo_tool
def update_thread(agent_key: str, thread_id: int | None = None, summary: str | None = None,
                  goal: str | None = None, status: str | None = None, title: str | None = None,
                  notes: list[NewThreadNote] | None = None, planned: list[NewActivity] | None = None,
                  missing: str | None = None) -> str:
    """Keep a thread current (the one of your task by default): `summary` is "where we are" — what the line
    has done and decided; `missing` what is left, most important first ('' when nothing is): new sessions see it
    in the map. Write both when you finish one of its tasks. `notes` adds open
    questions or decisions, `planned` tasks still to do at the end of the line; `status`: active, paused,
    done, dropped."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        task = plan_service.get_task(db, agent.task_id) if agent.task_id else None
        target = thread_id or (task.thread_id if task else None)
        if target is None:
            raise plan_service.PlanError("Your task is not on a thread: pass thread_id")
        thread = thread_service.get(db, target)
        fields = {k: v for k, v in (("summary", summary), ("missing", missing), ("goal", goal), ("status", status), ("title", title))
                  if v is not None}
        for note in notes or []:
            thread_service.add_note(db, thread, note.kind, note.text, agent, commit=False)
        thread = thread_service.update(db, thread, fields, agent)
        changes = [f"{name} saved" for name in fields]
        if notes:
            changes.append(f"{len(notes)} note{'' if len(notes) == 1 else 's'} added")
        if planned:
            tasks = thread_service.plan(db, thread, [p.model_dump() for p in planned], agent)
            changes.append("planned " + ", ".join(f"#{t.id} {t.title}" for t in tasks))
        return _with_notice(db, agent, _changed(f"THREAD #{thread.id} {thread.title}", changes))

    return _run(op)


class NewPageItem(BaseModel):
    kind: str = Field(..., description="decision (with its why), pitfall, code (where it lives) or question")
    text: str = Field(..., min_length=1)


@lineo_tool
def update_page(agent_key: str, page_id: int | None = None, title: str | None = None, what: str | None = None,
                how: str | None = None, add: list[NewPageItem] | None = None, resolve: list[int] | None = None,
                remove: list[int] | None = None, change: str | None = None, brainstorm_id: int | None = None,
                outdated: bool | None = None) -> str:
    """Keep a knowledge page current — usually when you finish a task (Lineo proposes the related pages).
    Change ONLY what changed: `what` (what it is) / `how` (how it works now) rewrite those parts; `add`
    decisions (with their why), pitfalls, code pointers, open questions; `resolve` closes items (answered
    questions, fixed pitfalls), `remove` deletes wrong ones (ids from open_item). No page_id + a `title`
    starts a page for a new topic; outdated=True sets aside one that no longer holds. Items are sourced to your task (and `brainstorm_id` if from a discussion)."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        page, added, changes = knowledge_service.update_page(db, agent, page_id, title, what, how,
                                                             [a.model_dump() for a in add or []], resolve, remove, change, brainstorm_id,
                                                             outdated)
        if added:
            changes.append(_ids(added))
        return _with_notice(db, agent, _changed(f"PAGE #{page.id} {page.title}", changes))

    return _run(op)


@lineo_tool
def log_progress(agent_key: str, note: str, activity_id: int | None = None) -> str:
    """Write a short progress note on your current activity (what you did, what's next, caveats).

    Notes are your working memory: you get them back from my_status and open_item,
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


@lineo_tool
def my_status(agent_key: str) -> str:
    """Where you are: your task, current activity with its notes, holds, completed work, your to-do list, the
    other agents on the task (with their keys), unread messages and what changed in the task."""

    def op(db: Session) -> str:
        agent = plan_service.require_agent(db, agent_key)
        db.commit()
        status = plan_service.render_agent_status(db, agent)
        parts = [status, plan_service.render_agents(db, agent), plan_service.pending_notice(db, agent)]
        return "\n\n".join(p for p in parts if p)

    return _run(op)


# --------------------------------------------------------------------------- waiting for the human

WAIT_SLICE_SECONDS = 240


@lineo_tool
async def wait_for_human(agent_key: str) -> str:
    """Wait while the human keeps your task paused.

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
            if hold is not None:
                return False, ""
            db.commit()
            return True, _with_notice(db, agent, "You can continue: the human released the hold.")

        return _run(op)

    while True:
        done, text = await anyio.to_thread.run_sync(check)
        if done:
            return text
        if time.monotonic() >= deadline:
            return ("Still waiting for the human on your task. Call wait_for_human again; "
                    "don't do anything else meanwhile.")
        await anyio.sleep(2)


# --------------------------------------------------------------------------- coordination

@lineo_tool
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
