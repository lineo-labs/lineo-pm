"""Brainstorms: the conversation an agent has with the human outside an open task.

Questions, research and taking stock are not work, so they don't become tasks; but ideas come out
of them. The human decides which conversations are worth keeping: `/brainstorm [topic]` makes the
agent call `open_brainstorm`, which files the conversation from that request on under a brainstorm
(a new one, or an earlier discussion on the topic the agent picks with `open_brainstorm(brainstorm_id=…)`). Without
it nothing is filed. The agent titles the brainstorm and notes ideas, decisions, open questions and
references as they come up. It ends by itself: another `/brainstorm`, work starting on a task, or a
few idle hours. When a request turns into work the task takes that request and is linked to the
brainstorm it came out of (see `plan_service._adopt_conversation`); once the task is done the
conversation goes back to that brainstorm.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from src.db.models import Agent, AgentEvent, Brainstorm, BrainstormNote, Task, ThreadBrainstorm
from src.db.models.brainstorm import BRAINSTORM_STATUSES, NOTE_KINDS
from src.services import plan_service
from src.services.plan_service import CONVERSATION_TYPES, NotFound, OPEN_TASK_STATUSES, PlanError

# a brainstorm idle this long is over: the next request is no longer part of it
IDLE_AFTER = timedelta(hours=3)
# earlier discussions considered when a brainstorm opens on a topic
SUGGEST_WITHIN = timedelta(days=90)
# earlier discussions offered to the agent when a brainstorm opens on a topic
CANDIDATES = 5
NOTE_ICONS = {"idea": "💡", "decision": "✅", "question": "❓", "reference": "🔗"}


def master(db: Session, agent: Agent) -> Agent:
    """The session's master agent (a subagent's conversation belongs to its master's brainstorm)."""
    root, seen = agent, set()
    while root.parent_agent_id and root.parent_agent_id not in seen:
        seen.add(root.id)
        parent = db.get(Agent, root.parent_agent_id)
        if parent is None:
            break
        root = parent
    return root


def _on_open_task(db: Session, agent: Agent) -> bool:
    task = db.get(Task, agent.task_id) if agent.task_id else None
    return task is not None and task.status in OPEN_TASK_STATUSES


def current(db: Session, agent: Agent) -> Brainstorm | None:
    owner = master(db, agent)
    brainstorm = db.get(Brainstorm, owner.brainstorm_id) if owner.brainstorm_id else None
    return brainstorm if brainstorm is not None and brainstorm.status == "open" else None


def _after_task(db: Session, agent: Agent) -> Brainstorm | None:
    """The open brainstorm the agent's just finished task came out of: the discussion resumes there."""
    task = db.get(Task, agent.task_id) if agent.task_id else None
    if task is None or task.status in OPEN_TASK_STATUSES or task.brainstorm_id is None:
        return None
    brainstorm = db.get(Brainstorm, task.brainstorm_id)
    return brainstorm if brainstorm is not None and brainstorm.status == "open" else None


def conversation_home(db: Session, agent: Agent, new_request: bool = False) -> Brainstorm | None:
    """The brainstorm the agent's conversation goes to now, or None (on a task, or not filed).

    An open task always wins. Otherwise the conversation goes to the brainstorm the human opened
    with `/brainstorm`, until it idles for IDLE_AFTER. A new request after a task that came out of a
    brainstorm goes back to it. What the agent says goes to a brainstorm only once a request put it
    there, so the wrap-up written right after `finish_task` stays on the finished task.
    """
    if _on_open_task(db, agent):
        return None
    brainstorm = current(db, agent)
    if new_request:
        owner = master(db, agent)
        if brainstorm is not None and brainstorm.updated_at < datetime.utcnow() - IDLE_AFTER:
            brainstorm = None
        brainstorm = brainstorm or _after_task(db, owner)
        owner.brainstorm_id = brainstorm.id if brainstorm else None
        if owner.task_id is not None:
            # the finished task is behind: a request outside a brainstorm is no longer its conversation
            owner.task_id = None
            owner.current_activity_id = None
    if brainstorm is not None:
        brainstorm.updated_at = datetime.utcnow()
    return brainstorm


def start(db: Session, agent: Agent, title: str | None = None, session: str | None = None) -> Brainstorm:
    now = datetime.utcnow()
    brainstorm = Brainstorm(
        title=(title or "").strip()[:255] or None,
        workspace=agent.workspace,
        session=session or plan_service.root_session(db, agent),
        status="open",
        created_by_agent_id=agent.id,
        created_at=now,
        updated_at=now,
    )
    db.add(brainstorm)
    db.flush()
    return brainstorm


def _adopt_loose(db: Session, owner: Agent, brainstorm: Brainstorm, leaving: Brainstorm | None = None) -> None:
    """File under `brainstorm` the conversation since the owner's latest request that is on no task
    and no brainstorm, or on the brainstorm it is `leaving` (the request that opened it, and what the
    agent said since)."""
    last_prompt = (db.query(AgentEvent.id).filter(AgentEvent.agent_id == owner.id, AgentEvent.type == "prompt")
                   .order_by(AgentEvent.id.desc()).first())
    if last_prompt is None:
        return
    (db.query(AgentEvent)
     .filter(AgentEvent.agent_id == owner.id, AgentEvent.id >= last_prompt[0], AgentEvent.type.in_(CONVERSATION_TYPES),
             AgentEvent.task_id.is_(None),
             AgentEvent.brainstorm_id.is_(None) if leaving is None
             else or_(AgentEvent.brainstorm_id.is_(None), AgentEvent.brainstorm_id == leaving.id))
     .update({AgentEvent.brainstorm_id: brainstorm.id}, synchronize_session=False))


def _is_fresh(db: Session, brainstorm: Brainstorm) -> bool:
    """Just opened: no title, no notes, no task. Nothing is lost if its conversation moves elsewhere."""
    return not brainstorm.title and not (
        db.query(BrainstormNote.id).filter(BrainstormNote.brainstorm_id == brainstorm.id).first()
        or db.query(Task.id).filter(Task.brainstorm_id == brainstorm.id).first()
    )


def open_for_agent(db: Session, agent: Agent, topic: str | None = None) -> tuple[Brainstorm, list[Brainstorm], Brainstorm | None]:
    """The human asked to keep this conversation (`/brainstorm [topic]`): file it under a new brainstorm
    from the latest request on. Returns (the brainstorm, earlier discussions that may be the same topic,
    the brainstorm left behind if it needs distilling)."""
    if _on_open_task(db, agent):
        raise PlanError(f"You are on task #{agent.task_id}: its conversation belongs to it. Tell the human, and "
                        "open the brainstorm once the task is finished (finish_task).")
    owner = master(db, agent)
    previous = current(db, owner)
    brainstorm = start(db, owner)
    owner.brainstorm_id = brainstorm.id
    _adopt_loose(db, owner, brainstorm, leaving=previous)
    if previous is not None and _is_fresh(db, previous) \
            and not db.query(AgentEvent.id).filter(AgentEvent.brainstorm_id == previous.id,
                                                   AgentEvent.type.in_(CONVERSATION_TYPES)).first():
        delete(db, previous, commit=False)  # opened twice in a row: nothing was said in the first one
        previous = None
    plan_service.log_event(db, "brainstorm_opened", f"{owner.name} opened a brainstorm"
                           + (f" on '{topic.strip()[:120]}'" if topic and topic.strip() else ""), owner,
                           payload={"brainstorm_id": brainstorm.id}, brainstorm_id=brainstorm.id)
    found = candidates(db, topic, brainstorm.workspace, exclude_id=brainstorm.id) if topic and topic.strip() else []
    left = previous if previous is not None and undistilled(db, previous) >= 2 else None
    db.commit()
    return brainstorm, found, left


def get(db: Session, brainstorm_id: int) -> Brainstorm:
    brainstorm = db.get(Brainstorm, brainstorm_id)
    if brainstorm is None:
        raise NotFound(f"Brainstorm {brainstorm_id} not found")
    return brainstorm


def add_notes(db: Session, brainstorm: Brainstorm, notes: list[dict], agent: Agent | None = None) -> list[BrainstormNote]:
    added = []
    for note in notes:
        kind = str(note.get("kind") or "idea").strip().lower()
        text = str(note.get("text") or "").strip()
        if kind not in NOTE_KINDS:
            raise PlanError(f"Invalid note kind '{kind}', expected one of {', '.join(NOTE_KINDS)}")
        if not text:
            continue
        item = BrainstormNote(brainstorm_id=brainstorm.id, kind=kind, text=text[:4000],
                              agent_id=agent.id if agent else None, created_at=datetime.utcnow())
        db.add(item)
        added.append(item)
    brainstorm.updated_at = datetime.utcnow()
    db.flush()
    return added


def note_for_agent(
    db: Session,
    agent: Agent,
    notes: list[dict],
    title: str | None = None,
    summary: str | None = None,
    resolve: list[int] | None = None,
    supersede: list[int] | None = None,
    brainstorm_id: int | None = None,
) -> tuple[Brainstorm, list[BrainstormNote]]:
    """An agent distills a brainstorm (its session's current one unless `brainstorm_id`): new notes, a
    title, `summary` (where the discussion is), questions answered (`resolve`), ideas overtaken
    (`supersede`). Notes are valid at once. It moves the distillation cursor to the latest message.

    Without a current brainstorm one is started, with the conversation since the latest request: the
    agent keeps ideas when the human asks, even without `/brainstorm`. `title` names or renames it.
    Returns the brainstorm and the notes added.
    """
    owner = master(db, agent)
    if brainstorm_id is not None:
        brainstorm = get(db, brainstorm_id)
    else:
        brainstorm = current(db, agent)
        if brainstorm is None:
            if _on_open_task(db, agent):
                raise PlanError(f"You are on task #{agent.task_id}: keep notes on it with log_progress, or pass "
                                "brainstorm_id to distill a brainstorm. Brainstorms collect conversation outside tasks.")
            brainstorm = start(db, owner)
            owner.brainstorm_id = brainstorm.id
            _adopt_loose(db, owner, brainstorm)
    title = (title or "").strip()[:255]
    if title:
        brainstorm.title = title
    added = add_notes(db, brainstorm, notes, agent)
    _mark_notes(db, brainstorm, resolve or [], "question", "resolved")
    _mark_notes(db, brainstorm, supersede or [], "idea", "superseded")
    if summary is not None:
        brainstorm.summary = summary.strip() or None
    brainstorm.distilled_until = latest_message_id(db, brainstorm.id)
    brainstorm.distilled_at = datetime.utcnow()
    db.commit()
    return brainstorm, added


def _mark_notes(db: Session, brainstorm: Brainstorm, ids: list[int], kind: str, flag: str) -> None:
    for note_id in ids:
        note = db.get(BrainstormNote, note_id)
        if note is None or note.brainstorm_id != brainstorm.id:
            raise NotFound(f"Note {note_id} not found in brainstorm {brainstorm.id}")
        if note.kind != kind:
            raise PlanError(f"Note {note_id} is a {note.kind}: only {kind}s can be {flag}")
        setattr(note, flag, True)


# --------------------------------------------------------------------------- distillation

# When to ask for it. A discussion nobody distilled yet has everything to lose: count its messages
# (requests and replies). Once distilled, count only the human's requests since: an agent's replies
# while it works are many and rarely add something to keep.
DISTILL_AFTER = 6          # messages, never distilled, when an agent stops
DISTILL_LEAVING = 2        # ... when the conversation leaves it or a task comes out of it
REDISTILL_AFTER = 6        # requests since the last distillation, when an agent stops
REDISTILL_LEAVING = 3      # ... when leaving


def latest_message_id(db: Session, brainstorm_id: int) -> int:
    return db.query(func.max(AgentEvent.id)).filter(AgentEvent.brainstorm_id == brainstorm_id,
                                                    AgentEvent.type.in_(("prompt", "said"))).scalar() or 0


def undistilled(db: Session, brainstorm: Brainstorm) -> int:
    """Requests and replies since the last distillation."""
    return db.query(func.count(AgentEvent.id)).filter(
        AgentEvent.brainstorm_id == brainstorm.id, AgentEvent.type.in_(("prompt", "said")),
        AgentEvent.id > (brainstorm.distilled_until or 0)).scalar() or 0


def _grown(db: Session, brainstorm: Brainstorm, since: int, leaving: bool = False) -> bool:
    """Whether enough was said after event `since` to ask an agent to distill it."""
    distilled = brainstorm.distilled_at is not None
    types = ("prompt",) if distilled else ("prompt", "said")
    count = db.query(func.count(AgentEvent.id)).filter(
        AgentEvent.brainstorm_id == brainstorm.id, AgentEvent.type.in_(types), AgentEvent.id > since).scalar() or 0
    if distilled:
        return count >= (REDISTILL_LEAVING if leaving else REDISTILL_AFTER)
    return count >= (DISTILL_LEAVING if leaving else DISTILL_AFTER)


def distill_request(db: Session, brainstorm: Brainstorm, why: str) -> str:
    count = undistilled(db, brainstorm)
    return (f"[LINEO] {why} Distill brainstorm #{brainstorm.id} {title_of(brainstorm)} ({count} message"
            f"{'' if count == 1 else 's'} since the last time): note_ideas(brainstorm_id={brainstorm.id}, notes, resolve, "
            f"supersede, summary) with only what is new{'' if brainstorm.title else ', and a title'}. "
            f"Its notes: open_item('b{brainstorm.id}').")


def stop_nudge(db: Session, agent: Agent) -> str | None:
    """When an agent stops after a long stretch of discussion that nobody distilled: ask it once."""
    if _on_open_task(db, agent):
        return None
    brainstorm = current(db, agent)
    if brainstorm is None or not _grown(db, brainstorm, max(brainstorm.distilled_until or 0, brainstorm.nudged_at_event or 0)):
        return None
    brainstorm.nudged_at_event = latest_message_id(db, brainstorm.id)
    db.commit()
    return distill_request(db, brainstorm, "Before you stop: this discussion has grown.")


def left_behind_hint(db: Session, previous: Brainstorm | None, home: Brainstorm | None) -> str | None:
    """The conversation left a brainstorm (it idled, or another one opened): distill what it left behind."""
    if previous is None or (home is not None and previous.id == home.id):
        return None
    if not _grown(db, previous, previous.distilled_until or 0, leaving=True):
        return None
    return distill_request(db, previous, "The conversation left this discussion.")


def task_hint(db: Session, task: Task) -> str | None:
    """A task came out of a brainstorm: fix the decisions that led to it first."""
    if task.brainstorm_id is None:
        return None
    brainstorm = db.get(Brainstorm, task.brainstorm_id)
    if brainstorm is None or not _grown(db, brainstorm, brainstorm.distilled_until or 0, leaving=True):
        return None
    return distill_request(db, brainstorm, "This task comes out of a discussion: first keep what led to it.")


def join(db: Session, agent: Agent, brainstorm_id: int) -> Brainstorm:
    """Continue an earlier brainstorm: the conversation outside tasks goes to it from the latest request
    on. A brainstorm the agent had just opened (`/brainstorm` on a topic discussed before) moves into it."""
    brainstorm = get(db, brainstorm_id)
    brainstorm.status = "open"
    brainstorm.updated_at = datetime.utcnow()
    owner = master(db, agent)
    previous = current(db, owner)
    if previous is not None and previous.id != brainstorm.id and _is_fresh(db, previous):
        (db.query(AgentEvent).filter(AgentEvent.brainstorm_id == previous.id)
         .update({AgentEvent.brainstorm_id: brainstorm.id}, synchronize_session=False))
        delete(db, previous, commit=False)
    owner.brainstorm_id = brainstorm.id
    if not _on_open_task(db, owner):
        _adopt_loose(db, owner, brainstorm)
    plan_service.log_event(db, "brainstorm_joined", f"{owner.name} joined brainstorm '{title_of(brainstorm)}'", owner,
                           payload={"brainstorm_id": brainstorm.id}, brainstorm_id=brainstorm.id)
    db.commit()
    return brainstorm


def update_note(db: Session, brainstorm: Brainstorm, note_id: int, fields: dict) -> BrainstormNote:
    """Human edit of a note: text, answered (questions), superseded (ideas)."""
    note = db.get(BrainstormNote, note_id)
    if note is None or note.brainstorm_id != brainstorm.id:
        raise NotFound(f"Note {note_id} not found in brainstorm {brainstorm.id}")
    if fields.get("text"):
        note.text = str(fields["text"]).strip()[:4000]
    for flag in ("resolved", "superseded"):
        if flag in fields and fields[flag] is not None:
            setattr(note, flag, bool(fields[flag]))
    brainstorm.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(note)
    return note


def delete_note(db: Session, brainstorm: Brainstorm, note_id: int) -> None:
    db.query(BrainstormNote).filter(BrainstormNote.id == note_id, BrainstormNote.brainstorm_id == brainstorm.id).delete()
    db.commit()


def update(db: Session, brainstorm: Brainstorm, fields: dict) -> Brainstorm:
    """Human edit of title / status / summary."""
    unknown = set(fields) - {"title", "status", "summary"}
    if unknown:
        raise PlanError(f"Unknown fields: {', '.join(sorted(unknown))}")
    if "status" in fields:
        if fields["status"] not in BRAINSTORM_STATUSES:
            raise PlanError(f"Invalid status '{fields['status']}', expected one of {', '.join(BRAINSTORM_STATUSES)}")
        brainstorm.status = fields["status"]
        if brainstorm.status != "open":
            db.query(Agent).filter(Agent.brainstorm_id == brainstorm.id).update({Agent.brainstorm_id: None})
    if "title" in fields:
        brainstorm.title = (fields["title"] or "").strip()[:255] or None
    if "summary" in fields:
        brainstorm.summary = (fields["summary"] or "").strip() or None
    brainstorm.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(brainstorm)
    return brainstorm


# a discussion touched this recently may still be going on: clean-up leaves it alone
CLEANUP_IDLE = timedelta(minutes=10)


def empty_ones(db: Session, workspace: str | None = None) -> list[Brainstorm]:
    """Brainstorms nothing came out of: no title, no notes, no task, no thread they feed, idle for a while."""
    q = db.query(Brainstorm).filter(Brainstorm.title.is_(None),
                                    Brainstorm.updated_at < datetime.utcnow() - CLEANUP_IDLE)
    if workspace:
        q = q.filter(Brainstorm.workspace == workspace)
    noted = {row[0] for row in db.query(BrainstormNote.brainstorm_id).distinct()}
    with_tasks = {row[0] for row in db.query(Task.brainstorm_id).filter(Task.brainstorm_id.isnot(None)).distinct()}
    feeding = {row[0] for row in db.query(ThreadBrainstorm.brainstorm_id).distinct()}
    return [b for b in q.all() if b.id not in noted | with_tasks | feeding]


def cleanup(db: Session, workspace: str | None = None) -> list[int]:
    """Delete the empty brainstorms (see `empty_ones`); returns their ids."""
    ids = []
    for brainstorm in empty_ones(db, workspace):
        ids.append(brainstorm.id)
        delete(db, brainstorm)
    return ids


def delete(db: Session, brainstorm: Brainstorm, commit: bool = True) -> None:
    db.query(Agent).filter(Agent.brainstorm_id == brainstorm.id).update({Agent.brainstorm_id: None})
    db.query(Task).filter(Task.brainstorm_id == brainstorm.id).update({Task.brainstorm_id: None})
    db.query(AgentEvent).filter(AgentEvent.brainstorm_id == brainstorm.id).delete()
    db.query(ThreadBrainstorm).filter(ThreadBrainstorm.brainstorm_id == brainstorm.id).delete()
    db.delete(brainstorm)
    if commit:
        db.commit()


# --------------------------------------------------------------------------- reading

def notes_of(db: Session, brainstorm_id: int) -> list[BrainstormNote]:
    return (db.query(BrainstormNote).filter(BrainstormNote.brainstorm_id == brainstorm_id)
            .order_by(BrainstormNote.id.asc()).all())


def conversation(db: Session, brainstorm_id: int, thinking: bool = False) -> list[AgentEvent]:
    types = CONVERSATION_TYPES if thinking else tuple(t for t in CONVERSATION_TYPES if t != "thinking")
    return (db.query(AgentEvent)
            .filter(AgentEvent.brainstorm_id == brainstorm_id, AgentEvent.type.in_(types))
            .order_by(AgentEvent.ts.asc(), AgentEvent.id.asc()).all())


def sessions(db: Session, brainstorm: Brainstorm) -> list[dict]:
    """The client sessions that took part, in order: the one that started it, then those that continued it.

    Built from the conversation and the notes (a subagent counts under its master's session).
    """
    talk = db.query(AgentEvent.agent_id, AgentEvent.ts).filter(AgentEvent.brainstorm_id == brainstorm.id,
                                                               AgentEvent.type.in_(("prompt", "said")))
    items = [(agent_id, ts, True) for agent_id, ts in talk]
    items += [(n.agent_id, n.created_at, False) for n in notes_of(db, brainstorm.id)]
    if brainstorm.created_by_agent_id:
        items.append((brainstorm.created_by_agent_id, brainstorm.created_at, False))
    return plan_service.sessions_of(db, items, brainstorm.session)


def similar(db: Session, request: str, workspace: str | None, exclude_id: int | None = None) -> list[Brainstorm]:
    """Earlier brainstorms of the workspace (titled or with notes) that the request seems to continue."""
    q = db.query(Brainstorm).filter(Brainstorm.updated_at >= datetime.utcnow() - SUGGEST_WITHIN)
    if workspace:
        q = q.filter(Brainstorm.workspace == workspace)
    if exclude_id is not None:
        q = q.filter(Brainstorm.id != exclude_id)
    candidates = q.all()
    if not candidates:
        return []
    notes: dict[int, list[str]] = {}
    for note in db.query(BrainstormNote).filter(BrainstormNote.brainstorm_id.in_([b.id for b in candidates])):
        notes.setdefault(note.brainstorm_id, []).append(note.text)
    # notes are what a discussion is about: they weigh like its title (a task's body weighs half)
    ranked = plan_service.rank_similar(
        request, None,
        [(b, b.title or "", " ".join(notes.get(b.id, [])), "", 0.0) for b in candidates if b.title or notes.get(b.id)],
        head_coverage=True,
    )
    return [b for _, b in ranked]


def candidates(db: Session, topic: str, workspace: str | None, exclude_id: int | None = None) -> list[Brainstorm]:
    """Earlier discussions the agent chooses from when a brainstorm opens on `topic`: the ones that share
    words with it first, then the latest of the workspace (the agent judges what is the same topic)."""
    found = similar(db, topic, workspace, exclude_id=exclude_id)[:CANDIDATES]
    if len(found) < CANDIDATES:
        recent = [b for b in listing(db, workspace, since=datetime.utcnow() - SUGGEST_WITHIN)
                  if b.id != exclude_id and b not in found]
        found += recent[:CANDIDATES - len(found)]
    return found


def render_opened(db: Session, brainstorm: Brainstorm, found: list[Brainstorm], left: Brainstorm | None) -> str:
    lines = [f"Brainstorm #{brainstorm.id} opened: the conversation from the human's request on is filed under it."]
    if found:
        lines.append("Earlier discussions — if one of them IS this topic, call open_brainstorm(brainstorm_id=…) "
                     "(this conversation moves there) and tell the human in one line which one you picked up; "
                     "otherwise keep the new one:")
        notes, _, tasks = _counts(db, [b.id for b in found])
        for b in found:
            meta = ", ".join(filter(None, [f"{notes.get(b.id, 0)} notes", f"{tasks[b.id]} tasks" if tasks.get(b.id) else None,
                                           f"last {b.updated_at:%Y-%m-%d}"]))
            lines.append(f"- #{b.id} {title_of(b)} ({meta})" + (f": {b.summary[:200]}" if b.summary else ""))
    lines.append("Title it with note_ideas once the topic is clear, and keep ideas, decisions, open questions and "
                 "references there as they come up.")
    if left is not None:
        lines.append(distill_request(db, left, "The conversation left this discussion."))
    return "\n".join(lines)


def link_task(db: Session, task: Task, brainstorm_id: int | None, agent: Agent | None = None) -> Task:
    """Say which brainstorm a task came out of (None: none), whoever chose it."""
    brainstorm = get(db, brainstorm_id) if brainstorm_id is not None else None
    task.brainstorm_id = brainstorm.id if brainstorm else None
    task.updated_at = datetime.utcnow()
    who = agent.name if agent else "human"
    summary = (f"{who} linked the task to brainstorm #{brainstorm.id} '{title_of(brainstorm)}'" if brainstorm
               else f"{who} unlinked the task from its brainstorm")
    plan_service.log_event(db, "task_edit", summary, agent, task.id)
    db.commit()
    db.refresh(task)
    return task


def tasks_from(db: Session, brainstorm_id: int) -> list[Task]:
    return db.query(Task).filter(Task.brainstorm_id == brainstorm_id).order_by(Task.id.asc()).all()


def listing(
    db: Session,
    workspace: str | None = None,
    query: str | None = None,
    since: datetime | None = None,
    include_untitled: bool = False,
) -> list[Brainstorm]:
    """Brainstorms, newest first. Untitled ones without notes are provisional: left out by default.

    `query` keeps the brainstorms whose title or notes share words with it, best match first.
    """
    q = db.query(Brainstorm)
    if workspace:
        q = q.filter(Brainstorm.workspace == workspace)
    if since:
        q = q.filter(Brainstorm.updated_at >= since)
    items = q.order_by(Brainstorm.updated_at.desc(), Brainstorm.id.desc()).all()
    noted = {row[0] for row in db.query(BrainstormNote.brainstorm_id).distinct()}
    if not include_untitled:
        items = [b for b in items if b.title or b.id in noted]
    if query:
        words = plan_service._keywords(query)
        texts: dict[int, str] = {b.id: b.title or "" for b in items}
        for note in db.query(BrainstormNote).filter(BrainstormNote.brainstorm_id.in_(list(texts))):
            texts[note.brainstorm_id] += " " + note.text
        scored = [(len(words & plan_service._keywords(texts[b.id])), b) for b in items]
        items = [b for score, b in sorted(scored, key=lambda x: -x[0]) if score]
    return items


def _counts(db: Session, ids: list[int]) -> tuple[dict[int, int], dict[int, int], dict[int, int]]:
    def count(column, *where):
        return dict(db.query(column, func.count()).filter(column.in_(ids), *where).group_by(column).all()) if ids else {}

    """(notes, messages, tasks) per brainstorm."""
    messages = count(AgentEvent.brainstorm_id, AgentEvent.type.in_(("prompt", "said")))
    return count(BrainstormNote.brainstorm_id), messages, count(Task.brainstorm_id)


def title_of(brainstorm: Brainstorm) -> str:
    return brainstorm.title or "(untitled)"


def render_list(db: Session, items: list[Brainstorm], limit: int = 20) -> str:
    if not items:
        return "No brainstorms."
    ids = [b.id for b in items[:limit]]
    notes, messages, tasks = _counts(db, ids)
    first_notes: dict[int, list[BrainstormNote]] = {}
    for note in db.query(BrainstormNote).filter(BrainstormNote.brainstorm_id.in_(ids)).order_by(BrainstormNote.id):
        first_notes.setdefault(note.brainstorm_id, []).append(note)
    lines = ["BRAINSTORMS:"]
    for b in items[:limit]:
        meta = ", ".join(filter(None, [
            f"{notes.get(b.id, 0)} notes", f"{messages.get(b.id, 0)} messages",
            f"{tasks[b.id]} tasks" if tasks.get(b.id) else None, b.status if b.status != "open" else None,
            f"updated {b.updated_at:%Y-%m-%d %H:%M}"]))
        lines.append(f"- #{b.id} {title_of(b)} — {meta}")
        if b.summary:
            lines.append(f"  {b.summary[:200]}")
        for note in [n for n in first_notes.get(b.id, []) if not (n.resolved or n.superseded)][:2]:
            lines.append(f"  {NOTE_ICONS[note.kind]} {note.text[:160]}")
    if len(items) > limit:
        lines.append(f"... and {len(items) - limit} more: narrow with query or since.")
    return "\n".join(lines)


def render(db: Session, brainstorm: Brainstorm, with_conversation: bool = False, thinking: bool = False) -> str:
    lines = [f"BRAINSTORM #{brainstorm.id} {title_of(brainstorm)} — {brainstorm.status}"
             + (f" [{brainstorm.workspace}]" if brainstorm.workspace else "")]
    if brainstorm.summary:
        lines.append(f"Where the discussion is: {brainstorm.summary}")
    notes = notes_of(db, brainstorm.id)
    for kind in NOTE_KINDS:
        of_kind = [n for n in notes if n.kind == kind]
        if of_kind:
            lines.append(f"{NOTE_ICONS[kind]} {kind}s:")
            lines += [f"- [#{n.id}] {n.text}" + (" (answered)" if n.resolved else "") + (" (superseded)" if n.superseded else "")
                      for n in of_kind]
    if not notes:
        lines.append("No notes yet.")
    pending = undistilled(db, brainstorm)
    if brainstorm.distilled_at:
        lines.append(f"Distilled {brainstorm.distilled_at:%Y-%m-%d %H:%M}, {pending} message{'' if pending == 1 else 's'} since.")
    elif pending:
        lines.append(f"Never distilled: {pending} messages.")
    taking_part = sessions(db, brainstorm)
    if taking_part:
        lines.append(plan_service.render_sessions(taking_part))
    tasks = tasks_from(db, brainstorm.id)
    if tasks:
        lines.append("Work that came out of it: " + ", ".join(f"#{t.id} {t.title} ({t.status})" for t in tasks))
    if with_conversation:
        events = conversation(db, brainstorm.id, thinking)
        lines.append("\nCONVERSATION:" if events else "\nNo conversation recorded.")
        lines += plan_service.conversation_lines(db, events)
    return "\n".join(lines)
