"""Threads: lines of work toward a goal, spanning tasks, sessions and brainstorms.

A thread's tasks are the stops on its line, in `Task.thread_order`: done, in progress, and planned
(tasks still to do). Brainstorms feed it; it keeps its own open questions and decisions and a living
summary ("where we are") that the agent finishing one of its tasks brings up to date. An agent
working on a task of a thread is given the thread's context, so no task is an island.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import func
from sqlalchemy.orm import Session

from src.db.models import Agent, Brainstorm, BrainstormNote, Task, Thread, ThreadBrainstorm, ThreadNote
from src.db.models.thread import THREAD_NOTE_KINDS, THREAD_STATUSES
from src.services import brainstorm_service, knowledge_service, plan_service
from src.services.plan_service import NotFound, PlanError

# pages listed to an agent reading a thread
PAGES_SHOWN = 8
STOP_ICONS = {"done": "✓", "in_progress": "▶", "paused": "Ⅱ", "todo": "○", "cancelled": "✗"}


def get(db: Session, thread_id: int) -> Thread:
    thread = db.get(Thread, thread_id)
    if thread is None:
        raise NotFound(f"Thread {thread_id} not found")
    return thread


def _touch(thread: Thread) -> None:
    thread.updated_at = datetime.utcnow()


def _moved(task: Task) -> None:
    """The task changed line. A closed task keeps its date: it says when the work ended, not when it was filed."""
    if task.status in plan_service.OPEN_TASK_STATUSES:
        task.updated_at = datetime.utcnow()


def _who(agent: Agent | None) -> str:
    return agent.name if agent else "human"


# --------------------------------------------------------------------------- threads

def create(db: Session, title: str, goal: str | None = None, workspace: str | None = None,
           agent: Agent | None = None, task_ids: list[int] | None = None, brainstorm_id: int | None = None) -> Thread:
    title = (title or "").strip()[:255]
    if not title:
        raise PlanError("A thread needs a title")
    now = datetime.utcnow()
    thread = Thread(title=title, goal=(goal or "").strip() or None, status="active",
                    workspace=workspace or (agent.workspace if agent else None),
                    created_by_agent_id=agent.id if agent else None, created_at=now, updated_at=now)
    db.add(thread)
    db.flush()
    for task_id in task_ids or []:
        add_task(db, thread, plan_service.get_task(db, task_id), agent, commit=False)
    if brainstorm_id is not None:
        link_brainstorm(db, thread, brainstorm_service.get(db, brainstorm_id), commit=False)
    db.commit()
    db.refresh(thread)
    return thread


def update(db: Session, thread: Thread, fields: dict, agent: Agent | None = None) -> Thread:
    """Edit title, goal, status, the summary ("where we are") or what is missing."""
    unknown = set(fields) - {"title", "goal", "status", "summary", "missing"}
    if unknown:
        raise PlanError(f"Unknown fields: {', '.join(sorted(unknown))}")
    if "status" in fields and fields["status"] not in THREAD_STATUSES:
        raise PlanError(f"Invalid status '{fields['status']}', expected one of {', '.join(THREAD_STATUSES)}")
    if "title" in fields:
        title = (fields.pop("title") or "").strip()[:255]
        if not title:
            raise PlanError("A thread needs a title")
        thread.title = title
    for key in ("goal", "summary", "missing"):
        if key in fields:
            setattr(thread, key, (fields[key] or "").strip() or None)
    if "summary" in fields or "missing" in fields:
        thread.summary_updated_at = datetime.utcnow()
        thread.summary_by_agent_id = agent.id if agent else None
    if "status" in fields:
        thread.status = fields["status"]
    _touch(thread)
    db.commit()
    db.refresh(thread)
    return thread


def delete(db: Session, thread: Thread) -> None:
    """Delete a thread; its tasks stay on the board, off the line."""
    db.query(Task).filter(Task.thread_id == thread.id).update({Task.thread_id: None, Task.thread_order: 0})
    db.query(ThreadNote).filter(ThreadNote.thread_id == thread.id).delete()
    db.query(ThreadBrainstorm).filter(ThreadBrainstorm.thread_id == thread.id).delete()
    db.delete(thread)
    db.commit()


# --------------------------------------------------------------------------- the line (tasks)

def tasks_of(db: Session, thread_id: int) -> list[Task]:
    return (db.query(Task).filter(Task.thread_id == thread_id)
            .order_by(Task.thread_order.asc(), Task.id.asc()).all())


def add_task(db: Session, thread: Thread, task: Task, agent: Agent | None = None, commit: bool = True) -> Task:
    """Put a task on the thread's line, at the end (a task is on one thread at most)."""
    if task.thread_id != thread.id:
        last = db.query(func.max(Task.thread_order)).filter(Task.thread_id == thread.id).scalar() or 0
        task.thread_id, task.thread_order = thread.id, last + 1
        _moved(task)
        plan_service.log_event(db, "task_edit", f"{_who(agent)} put the task on thread #{thread.id} '{thread.title}'",
                               agent, task.id)
        _touch(thread)
    if commit:
        db.commit()
        db.refresh(task)
    return task


def remove_task(db: Session, task: Task, agent: Agent | None = None) -> Task:
    if task.thread_id is not None:
        thread = db.get(Thread, task.thread_id)
        if thread is not None:
            _touch(thread)
        task.thread_id, task.thread_order = None, 0
        _moved(task)
        plan_service.log_event(db, "task_edit", f"{_who(agent)} took the task off its thread", agent, task.id)
    db.commit()
    db.refresh(task)
    return task


def set_thread(db: Session, task: Task, thread_id: int | None, agent: Agent | None = None) -> Task:
    """Put a task on a thread (None: off any thread)."""
    if thread_id is None:
        return remove_task(db, task, agent)
    return add_task(db, get(db, thread_id), task, agent)


def plan(db: Session, thread: Thread, items: list[dict], agent: Agent | None = None) -> list[Task]:
    """Planned stops: new tasks still to do, at the end of the line (nobody works on them yet)."""
    created = []
    for item in items:
        title = str(item.get("title") or "").strip()
        if not title:
            continue
        task = plan_service.create_task(db, title[:255], item.get("description"), workspace=thread.workspace)
        if agent is not None:
            task.created_by, task.created_by_agent_id = "agent", agent.id
        add_task(db, thread, task, agent, commit=False)
        created.append(task)
    db.commit()
    return created


def reorder(db: Session, thread: Thread, ordered_ids: list[int]) -> list[Task]:
    tasks = {t.id: t for t in tasks_of(db, thread.id)}
    if set(ordered_ids) != set(tasks):
        raise PlanError("The new order must list every task of the thread exactly once")
    for index, task_id in enumerate(ordered_ids, start=1):
        tasks[task_id].thread_order = index
    _touch(thread)
    db.commit()
    return tasks_of(db, thread.id)


# --------------------------------------------------------------------------- brainstorms and notes

def brainstorms_of(db: Session, thread_id: int) -> list[Brainstorm]:
    return (db.query(Brainstorm).join(ThreadBrainstorm, ThreadBrainstorm.brainstorm_id == Brainstorm.id)
            .filter(ThreadBrainstorm.thread_id == thread_id).order_by(ThreadBrainstorm.id.asc()).all())


def threads_of_brainstorm(db: Session, brainstorm_id: int) -> list[Thread]:
    return (db.query(Thread).join(ThreadBrainstorm, ThreadBrainstorm.thread_id == Thread.id)
            .filter(ThreadBrainstorm.brainstorm_id == brainstorm_id).order_by(Thread.id.asc()).all())


def link_brainstorm(db: Session, thread: Thread, brainstorm: Brainstorm, commit: bool = True) -> None:
    exists = db.query(ThreadBrainstorm.id).filter(ThreadBrainstorm.thread_id == thread.id,
                                                  ThreadBrainstorm.brainstorm_id == brainstorm.id).first()
    if not exists:
        db.add(ThreadBrainstorm(thread_id=thread.id, brainstorm_id=brainstorm.id, created_at=datetime.utcnow()))
        _touch(thread)
    if commit:
        db.commit()


def unlink_brainstorm(db: Session, thread: Thread, brainstorm_id: int) -> None:
    db.query(ThreadBrainstorm).filter(ThreadBrainstorm.thread_id == thread.id,
                                      ThreadBrainstorm.brainstorm_id == brainstorm_id).delete()
    _touch(thread)
    db.commit()


def notes_of(db: Session, thread_id: int) -> list[ThreadNote]:
    return db.query(ThreadNote).filter(ThreadNote.thread_id == thread_id).order_by(ThreadNote.id.asc()).all()


def add_note(db: Session, thread: Thread, kind: str, text: str, agent: Agent | None = None,
             commit: bool = True) -> ThreadNote | None:
    kind = (kind or "question").strip().lower()
    if kind not in THREAD_NOTE_KINDS:
        raise PlanError(f"Invalid note kind '{kind}', expected one of {', '.join(THREAD_NOTE_KINDS)}")
    text = (text or "").strip()
    if not text:
        return None
    note = ThreadNote(thread_id=thread.id, kind=kind, text=text[:4000], resolved=False,
                      agent_id=agent.id if agent else None, created_at=datetime.utcnow())
    db.add(note)
    _touch(thread)
    if commit:
        db.commit()
        db.refresh(note)
    return note


def update_note(db: Session, note_id: int, fields: dict) -> ThreadNote:
    note = db.get(ThreadNote, note_id)
    if note is None:
        raise NotFound(f"Note {note_id} not found")
    if "resolved" in fields:
        note.resolved = bool(fields["resolved"])
    if fields.get("text"):
        note.text = str(fields["text"]).strip()[:4000]
    db.commit()
    db.refresh(note)
    return note


def delete_note(db: Session, note_id: int) -> None:
    db.query(ThreadNote).filter(ThreadNote.id == note_id).delete()
    db.commit()


def from_brainstorm(db: Session, brainstorm: Brainstorm, title: str | None = None, goal: str | None = None,
                    idea_ids: list[int] | None = None, agent: Agent | None = None) -> Thread:
    """Turn a discussion into a line of work: chosen ideas become planned tasks, its open questions and
    decisions go to the thread, the tasks that already came out of it join the line, and it feeds the thread."""
    thread = create(db, title or brainstorm.title or "Untitled thread", goal, brainstorm.workspace, agent)
    link_brainstorm(db, thread, brainstorm, commit=False)
    for task in brainstorm_service.tasks_from(db, brainstorm.id):
        if task.thread_id is None:
            add_task(db, thread, task, agent, commit=False)
    notes = brainstorm_service.notes_of(db, brainstorm.id)
    for note in notes:
        if note.kind in THREAD_NOTE_KINDS:
            add_note(db, thread, note.kind, note.text, agent, commit=False)
    chosen = set(idea_ids or [])
    plan(db, thread, [{"title": n.text} for n in notes if n.id in chosen], agent)
    db.commit()
    db.refresh(thread)
    return thread


# --------------------------------------------------------------------------- reading

def listing(db: Session, workspace: str | None = None, statuses: tuple[str, ...] | None = None,
            query: str | None = None) -> list[Thread]:
    q = db.query(Thread)
    if workspace:
        q = q.filter(Thread.workspace == workspace)
    if statuses:
        q = q.filter(Thread.status.in_(statuses))
    items = q.order_by(Thread.updated_at.desc(), Thread.id.desc()).all()
    if query:
        ranked = rank(db, query, None, items)
        items = [t for _, t in ranked]
    return items


def stops(db: Session, thread_ids: list[int]) -> dict[int, list[Task]]:
    out: dict[int, list[Task]] = {}
    if not thread_ids:
        return out
    for task in (db.query(Task).filter(Task.thread_id.in_(thread_ids))
                 .order_by(Task.thread_order.asc(), Task.id.asc())):
        out.setdefault(task.thread_id, []).append(task)
    return out


def rank(db: Session, title: str, description: str | None, threads: list[Thread]) -> list[tuple[float, Thread]]:
    """Threads that `title` (+ `description`) looks part of: their title, goal and tasks' titles (what the
    line is about) weigh fully, the summary half."""
    line = stops(db, [t.id for t in threads])
    return plan_service.rank_similar(title, description, [
        (t, t.title, " ".join([t.goal or "", *(task.title for task in line.get(t.id, []))]), t.summary or "", 0.0)
        for t in threads
    ], head_coverage=True)


def similar(db: Session, title: str, description: str | None, workspace: str | None) -> list[Thread]:
    """Active threads of the workspace that new work looks part of."""
    return [t for _, t in rank(db, title, description, listing(db, workspace, ("active",)))]


def _stop_line(task: Task, current_id: int | None = None) -> str:
    line = f"{STOP_ICONS.get(task.status, '·')} #{task.id} {task.title} — {task.status}"
    if task.id == current_id:
        line += "  ← this task"
    if task.summary:
        line += f": {task.summary if len(task.summary) <= 160 else task.summary[:157] + '...'}"
    return line


def render(db: Session, thread: Thread, current_task_id: int | None = None) -> str:
    """The thread for an agent: goal, where we are, the line, open questions and decisions."""
    lines = [f"THREAD #{thread.id} {thread.title} — {thread.status}"
             + (f" [{thread.workspace}]" if thread.workspace else "")]
    if thread.goal:
        lines.append(f"Goal: {thread.goal}")
    lines.append(f"Where we are: {thread.summary}" if thread.summary else "Where we are: (no summary yet)")
    if thread.missing:
        lines.append(f"Missing: {thread.missing}")
    tasks = tasks_of(db, thread.id)
    lines.append("The line:" if tasks else "The line: no tasks yet.")
    lines += [f"  {_stop_line(t, current_task_id)}" for t in tasks]
    notes = notes_of(db, thread.id)
    questions = [n for n in notes if n.kind == "question" and not n.resolved]
    decisions = [n for n in notes if n.kind == "decision"]
    if questions:
        lines.append("Open questions:")
        lines += [f"  ❓ {n.text}" for n in questions]
    if decisions:
        lines.append("Decisions:")
        lines += [f"  ✅ {n.text}" for n in decisions]
    feeds = brainstorms_of(db, thread.id)
    if feeds:
        lines.append("Fed by: " + ", ".join(f"brainstorm #{b.id} {brainstorm_service.title_of(b)}" for b in feeds))
    pages = knowledge_service.pages_of_tasks(db, [t.id for t in tasks])
    if pages:
        more = f" and {len(pages) - PAGES_SHOWN} more" if len(pages) > PAGES_SHOWN else ""
        lines.append("Knowledge its tasks wrote: " + ", ".join(f"p{p.id} {p.title}" for p in pages[:PAGES_SHOWN]) + more)
    return "\n".join(lines)


def context_for(db: Session, task: Task) -> str | None:
    """What an agent working on `task` should know about its thread."""
    if task.thread_id is None:
        return None
    thread = db.get(Thread, task.thread_id)
    if thread is None:
        return None
    return ("This task is part of a thread (a line of work): keep its goal in mind and build on its other tasks.\n"
            + render(db, thread, current_task_id=task.id))


def finish_reminder(db: Session, task: Task) -> str | None:
    if task.thread_id is None:
        return None
    thread = db.get(Thread, task.thread_id)
    if thread is None:
        return None
    return (f"This task is a stop on thread #{thread.id} '{thread.title}'. Bring it up to date: "
            f"update_thread(thread_id={thread.id}, summary=…, missing=…) — summary: where the line is now, what was "
            "decided; missing: what is left, most important first (new sessions see it in the map). Add open questions or decisions that came up (questions / decisions).")


def suggestion(db: Session, task: Task) -> str | None:
    """A hint when new work (not on a thread) looks part of an active thread."""
    if task.thread_id is not None:
        return None
    found = similar(db, task.title, task.description, task.workspace)[:2]
    if not found:
        return None
    names = "; ".join(f"#{t.id} {t.title}" + (f" (goal: {t.goal[:80]})" if t.goal else "") for t in found)
    return (f"This task may be part of thread {names}. If it is, call update_task(thread_id={found[0].id}) — "
            "you'll get the thread's goal, summary and other tasks.")


def render_list(db: Session, threads: list[Thread], limit: int = 20) -> str:
    if not threads:
        return "No threads."
    line = stops(db, [t.id for t in threads[:limit]])
    out = ["THREADS:"]
    for thread in threads[:limit]:
        tasks = line.get(thread.id, [])
        done = sum(1 for t in tasks if t.status == "done")
        now = sum(1 for t in tasks if t.status in ("in_progress", "paused"))
        planned = sum(1 for t in tasks if t.status == "todo")
        out.append(f"- #{thread.id} {thread.title} — {thread.status}, {done} done · {now} now · {planned} planned"
                   + (f" [{thread.workspace}]" if thread.workspace else ""))
        if thread.goal:
            out.append(f"  goal: {thread.goal[:160]}")
    if len(threads) > limit:
        out.append(f"... and {len(threads) - limit} more.")
    return "\n".join(out)


def brainstorm_questions(db: Session, thread_id: int) -> list[BrainstormNote]:
    """Open questions and decisions of the brainstorms that feed the thread (shown alongside its own)."""
    ids = [b.id for b in brainstorms_of(db, thread_id)]
    if not ids:
        return []
    return (db.query(BrainstormNote).filter(BrainstormNote.brainstorm_id.in_(ids),
                                            BrainstormNote.kind.in_(("question", "decision")),
                                            BrainstormNote.resolved.is_(False))
            .order_by(BrainstormNote.id.asc()).all())
