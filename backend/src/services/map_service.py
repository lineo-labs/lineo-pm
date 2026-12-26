"""The project map: what an agent gets when a session starts.

An index, not the content: what the project is, where the work stands, open discussions, recent
decisions and knowledge pages, each with a reference and what it costs to open. The agent opens only
what its request needs (`open_item`). It is composed from the data every time, so it can't fall
behind it, and it never exceeds `MAP_BUDGET` tokens: a bigger project selects more, it doesn't grow.

References are a letter and an id: t12 task, a40 activity, th3 thread, b28 brainstorm, p11 page.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy.orm import Session

from src.db.models import Agent, Brainstorm, BrainstormNote, KnowledgePage, PageItem, Project, Task, Thread, ThreadNote
from src.services import brainstorm_service, knowledge_service, plan_service, thread_service, usage_service
from src.services.plan_service import PlanError

MAP_BUDGET = 500
MAX_ABOUT = 400
REF = re.compile(r"^(th|t|a|b|p)[\s#:_-]*(\d*)$")


@dataclass
class _Section:
    """A block of the map: its lines best first, and how to see the ones left out (if it says so)."""

    title: str
    lines: list[str]
    more: str = ""
    total: int = 0
    shown: int = 0

    def text(self) -> str:
        if not self.shown:
            return ""
        out = [self.title, *self.lines[:self.shown]]
        left = max(self.total, len(self.lines)) - self.shown
        if left and self.more:
            out.append(f"  +{left} more: {self.more}")
        return "\n".join(out)


@dataclass
class _Map:
    head: str
    sections: list[_Section] = field(default_factory=list)

    def text(self) -> str:
        return "\n\n".join([self.head, *(t for t in (s.text() for s in self.sections) if t)])


def _short(text: str | None, limit: int) -> str:
    text = " ".join((text or "").split())
    return text if len(text) <= limit else text[:limit - 1].rstrip() + "…"


def _first_sentence(text: str | None, limit: int) -> str:
    text = " ".join((text or "").split())
    return _short(re.split(r"(?<=[.!?])\s", text, maxsplit=1)[0], limit)


def _cost(text: str) -> str:
    """Tokens to open an entry, rounded: enough to decide whether it is worth it."""
    tokens = usage_service.estimate(text)
    return f"~{max(10, round(tokens, -1))}" if tokens < 1000 else f"~{tokens / 1000:.1f}k"


# --------------------------------------------------------------------------- the rules

def rules(agent: Agent) -> str:
    """How to use Lineo, injected at session start. Every session pays for it: keep it short."""
    return (
        f"LINEO is this project's memory and board. Your agent_key is '{agent.key}': pass it to every Lineo tool.\n"
        "- CONTEXT: before re-reading the project or asking the human again, `open_item` what your request "
        "needs; `search` finds what the map leaves out.\n"
        "- WORK (editing files, commands that change things) goes on a TASK: `join_task` if an open one matches (it "
        "also resumes or reopens it), otherwise `start_task` with a title and the first activities. Questions need "
        "no task: just answer.\n"
        "- One ACTIVITY at a time: `claim_activity`, work, `complete_activity` with a short result (it claims "
        "the next); `add_activities` you discover; `finish_task` with a summary once all are done or removed. Subagents join your task: tell "
        "them which activity id to claim.\n"
        "- DISCUSSIONS are kept only if the human asks (`/brainstorm`, \"keep this discussion\"): `open_brainstorm`, "
        "then `note_ideas`. If others produce ideas worth keeping, suggest `/brainstorm` once.\n"
        "- [LINEO] notices bring the human's edits, messages and requests: follow them, answer with `send_message`. "
        "If the task is paused call `wait_for_human` and do nothing else.\n"
        "- `log_progress` keeps short notes (done / next / caveats); `my_status` gives them back."
    )


# --------------------------------------------------------------------------- what the project is

def about(db: Session, workspace: str | None) -> str | None:
    project = db.get(Project, workspace) if workspace else None
    return project.about if project else None


def describe(db: Session, workspace: str | None, text: str, agent: Agent | None = None) -> Project:
    """Write (or rewrite) what a workspace is; no agent means the human wrote it."""
    text = " ".join((text or "").split())
    if not text:
        raise PlanError("Say what the project is, in one or two sentences")
    if len(text) > MAX_ABOUT:
        raise PlanError(f"Too long ({len(text)} characters, at most {MAX_ABOUT}): every session reads it")
    if not workspace:
        raise PlanError("A description belongs to a workspace: which one?")
    project = db.get(Project, workspace)
    if project is None:
        project = Project(workspace=workspace)
        db.add(project)
    project.about, project.updated_at, project.updated_by_agent_id = text, datetime.utcnow(), agent.id if agent else None
    db.commit()
    return project


# --------------------------------------------------------------------------- the map

def _open_tasks(db: Session, workspace: str | None) -> _Section:
    order = {"in_progress": 0, "paused": 1, "todo": 2}
    tasks = sorted(plan_service.board(db, workspace, plan_service.OPEN_TASK_STATUSES), key=lambda t: order[t.status])
    lines = []
    for task in tasks[:8]:
        activities = plan_service.task_activities(db, task.id)
        done = sum(1 for a in activities if a.status == "done")
        progress = f" {done}/{len(activities)}" if activities else ""
        lines.append(f"  t{task.id} {_short(task.title, 90)} — {task.status}{progress}"
                     f"  {_cost(plan_service.render_task(db, task))}")
    return _Section("OPEN TASKS", lines, "search(kind='tasks')", len(tasks))


def _threads(db: Session, workspace: str | None) -> _Section:
    threads = thread_service.listing(db, workspace, ("active", "paused"))
    stops = thread_service.stops(db, [t.id for t in threads[:4]])
    lines = []
    for thread in threads[:4]:
        tasks = stops.get(thread.id, [])
        done = sum(1 for t in tasks if t.status == "done")
        # what is left tells a new session more than what was done
        where = f"missing: {_short(thread.missing, 180)}" if thread.missing else _short(thread.summary or thread.goal, 140)
        lines.append(f"  th{thread.id} {_short(thread.title, 80)} — {done}/{len(tasks)} tasks done"
                     f"{': ' + where if where else ''}  {_cost(thread_service.render(db, thread))}")
    return _Section("LINES OF WORK", lines, "search(kind='threads')", len(threads))


def _finished(db: Session, workspace: str | None) -> _Section:
    lines = [f"  t{task.id} {_short(task.title, 70)} ({task.updated_at:%Y-%m-%d})"
             f"{': ' + _first_sentence(task.summary, 80) if task.summary else ''}"
             for task in plan_service.board(db, workspace, ("done",))[:3]]
    return _Section("LAST FINISHED", lines)


def _discussions(db: Session, workspace: str | None) -> _Section:
    items = [b for b in brainstorm_service.listing(db, workspace) if b.status == "open" and b.title]
    lines = [f"  b{b.id} {_short(b.title, 90)} ({b.updated_at:%Y-%m-%d})  {_cost(brainstorm_service.render(db, b))}"
             for b in items[:3]]
    return _Section("DISCUSSIONS", lines, "search(kind='brainstorms')", len(items))


def _decisions(db: Session, workspace: str | None) -> _Section:
    """The latest decisions wherever they were written, each pointing to what explains it."""
    limit = 4
    found: list[tuple[datetime, str, str]] = []

    def collect(query, model, parent, prefix: str) -> None:
        if workspace:
            query = query.filter(parent.workspace == workspace)
        for note, parent_id in query.order_by(model.created_at.desc(), model.id.desc()).limit(limit):
            found.append((note.created_at, note.text, f"{prefix}{parent_id}"))

    collect(db.query(BrainstormNote, Brainstorm.id).join(Brainstorm, Brainstorm.id == BrainstormNote.brainstorm_id)
            .filter(BrainstormNote.kind == "decision", BrainstormNote.superseded.is_(False)),
            BrainstormNote, Brainstorm, "b")
    collect(db.query(ThreadNote, Thread.id).join(Thread, Thread.id == ThreadNote.thread_id)
            .filter(ThreadNote.kind == "decision"), ThreadNote, Thread, "th")
    collect(db.query(PageItem, KnowledgePage.id).join(KnowledgePage, KnowledgePage.id == PageItem.page_id)
            .filter(PageItem.kind == "decision", PageItem.resolved.is_(False), KnowledgePage.outdated.is_(False)),
            PageItem, KnowledgePage, "p")
    lines, seen = [], set()
    for _, text, ref in sorted(found, key=lambda x: x[0], reverse=True):
        if text not in seen and len(lines) < limit:
            seen.add(text)
            lines.append(f"  - {_short(text, 110)} ({ref})")
    return _Section("RECENT DECISIONS", lines)


def _pages(db: Session, workspace: str | None) -> _Section:
    pages = sorted(knowledge_service.listing(db, workspace, current=True), key=lambda p: p.updated_at, reverse=True)
    lines = [f"  p{p.id} {_short(p.title, 80)}  {_cost(knowledge_service.render(db, p))}" for p in pages[:20]]
    return _Section("KNOWLEDGE", lines, "search(query)", len(pages))


def render_map(db: Session, workspace: str | None, budget: int = MAP_BUDGET) -> str:
    """The map of a workspace, within `budget` tokens.

    Sections take one line each in turn, most useful first, until the next line would not fit: a long
    list of open tasks can't push the decisions and the knowledge out.
    """
    pages = _pages(db, workspace)
    what = about(db, workspace)
    if what is None:
        what = "(not described yet: once you know what it is, call describe_project)"
        if not pages.lines:
            what += ("\nThe project's memory is empty: tell the human once, in one line, that `/lineo-init` "
                     "sets it up with them.")
    result = _Map(f"PROJECT MAP{' — ' + workspace if workspace else ''}: {what}\n"
                  "~n = tokens to open it with open_item(ref)")
    result.sections = [_open_tasks(db, workspace), _threads(db, workspace), _finished(db, workspace),
                       _decisions(db, workspace), pages, _discussions(db, workspace)]
    growing = [s for s in result.sections if s.lines]
    if not growing:
        return result.head.rsplit("\n", 1)[0] + "\nNothing recorded yet: this is the first work here."
    while growing:
        for section in list(growing):
            section.shown += 1
            if usage_service.estimate(result.text()) > budget:
                section.shown -= 1
                growing.remove(section)
            elif section.shown == len(section.lines):
                growing.remove(section)
    return result.text()


# --------------------------------------------------------------------------- opening an entry

def _own(db: Session, kind: str | None, agent: Agent | None) -> tuple[str, int]:
    """What a reference without a number means: the agent's task (or its thread), or its current brainstorm."""
    task = db.get(Task, agent.task_id) if agent and agent.task_id else None
    if kind in (None, "t") and task:
        return "t", task.id
    if kind == "th" and task and task.thread_id:
        return "th", task.thread_id
    if kind in (None, "b") and agent:
        brainstorm = brainstorm_service.current(db, agent)
        if brainstorm:
            return "b", brainstorm.id
    raise PlanError({"th": "Your task is not on a thread", "b": "No current brainstorm"}.get(
        kind, "You are not on a task") + ": pass a ref with its number (search finds it)")


def _task(db: Session, task: Task, agent: Agent | None) -> str:
    text = plan_service.render_task(db, task)
    if task.summary:
        text += f"\nOutcome: {task.summary}"
    sessions = plan_service.task_sessions(db, task)
    if len(sessions) > 1 or (sessions and agent and sessions[0]["session"] != plan_service.root_session(db, agent)):
        text += "\n" + plan_service.render_sessions(sessions)
    if agent and task.id == agent.task_id:
        agent.last_seen_version = task.version
        thread = thread_service.context_for(db, task)
        if thread:
            text += "\n\n" + thread
    elif task.thread_id:  # someone else's task: where its line is, not all of it
        thread = db.get(Thread, task.thread_id)
        if thread:
            text += f"\nThread: th{thread.id} {thread.title}"
    return text


def open_item(db: Session, ref: str | None, conversation: bool = False, thinking: bool = False,
              agent: Agent | None = None) -> str:
    """Any entry by its reference (the agent's own without one); `conversation` adds the messages it comes from."""
    match = REF.match((ref or "").strip().lower()) if ref else None
    if ref and (match is None or (not match.group(2) and match.group(1) in "ap")):
        raise PlanError(f"Unknown reference '{ref}': use t12 (task), a40 (activity), th3 (thread), "
                        "b28 (brainstorm) or p11 (page)")
    if match and match.group(2):
        kind, item_id = match.group(1), int(match.group(2))
    else:
        kind, item_id = _own(db, match.group(1) if match else None, agent)
    if kind == "b":
        return brainstorm_service.render(db, brainstorm_service.get(db, item_id), conversation, thinking)
    if kind == "p":
        text = knowledge_service.render(db, knowledge_service.get(db, item_id))
    elif kind == "th":
        text = thread_service.render(db, thread_service.get(db, item_id), agent.task_id if agent else None)
    elif kind == "a":
        activity = plan_service.get_activity(db, item_id)
        text = plan_service.render_activity_detail(db, activity)
        if conversation:
            task = plan_service.get_task(db, activity.task_id)
            events = plan_service.conversation(db, task.id, activity.id, thinking)
            text += "\n\n" + plan_service.render_conversation(db, task, events, activity)
        return text
    else:
        task = plan_service.get_task(db, item_id)
        text = _task(db, task, agent)
        if conversation:
            events = plan_service.conversation(db, task.id, None, thinking)
            text += "\n\n" + plan_service.render_conversation(db, task, events)
        return text
    if conversation:
        text += "\n\nIt has no conversation of its own: open the tasks or brainstorms it refers to (t…, b…)."
    return text


# --------------------------------------------------------------------------- finding entries

SEARCH_KINDS = ("tasks", "threads", "brainstorms", "pages")
SEARCH_ALL_LIMIT = 8  # per kind, when looking through all of them


def search(db: Session, workspace: str | None, query: str | None = None, kind: str = "all",
           status: str | None = None, branch: str | None = None, session: str | None = None,
           since: datetime | None = None, until: datetime | None = None) -> str:
    """Tasks, threads, brainstorms and pages about `query` (or all of them), each kind with its own list."""
    kind = (kind or "all").strip().lower()
    if kind != "all" and not kind.endswith("s"):
        kind += "s"
    if kind != "all" and kind not in SEARCH_KINDS:
        raise PlanError(f"Unknown kind '{kind}': use all, {', '.join(SEARCH_KINDS)}")
    if kind == "all" and (status or branch or session):
        kind = "tasks"  # only tasks have them all
    if (branch or session) and kind != "tasks":
        raise PlanError("branch and session filter tasks only: use kind='tasks'")
    if status and kind not in ("tasks", "threads"):
        raise PlanError("Only tasks and threads have a status to filter by")
    query = (query or "").strip() or None
    every = kind == "all"
    limit = {"limit": SEARCH_ALL_LIMIT} if every else {}

    def in_time(items: list) -> list:
        return [i for i in items if (not since or i.updated_at >= since) and (not until or i.updated_at < until)]

    found = []
    if kind in ("all", "tasks"):
        text = plan_service.render_board(
            db, workspace, branch=branch, statuses=plan_service.parse_statuses(status or ("all" if query else "open")),
            session=session, since=since, until=until, query=query, **limit)
        if not (every and text.startswith("BOARD: no ")):
            found.append(text)
    if kind in ("all", "threads"):
        wanted = status or ("all" if query else "active,paused")
        statuses = None if wanted == "all" else tuple(s.strip() for s in wanted.split(",") if s.strip())
        items = in_time(thread_service.listing(db, workspace, statuses, query))
        if items or not every:
            found.append(thread_service.render_list(db, items, **limit))
    if kind in ("all", "brainstorms"):
        items = in_time(brainstorm_service.listing(db, workspace, query))
        if items or not every:
            found.append(brainstorm_service.render_list(db, items, **limit))
    if kind in ("all", "pages"):
        items = in_time(knowledge_service.listing(db, workspace, query))
        if items or not every:
            found.append(knowledge_service.render_list(db, items, **limit))
    if not found:
        return "Nothing found."
    return "\n\n".join([*found, "Open one with open_item: t (task), th (thread), b (brainstorm) or p (page) + its number."])
