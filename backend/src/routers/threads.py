"""Thread routes: lines of work, the tasks on them, their notes and the brainstorms that feed them."""

from fastapi import APIRouter, Depends
from fastapi.responses import PlainTextResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from src.db.database import get_db
from src.db.models import Thread, ThreadBrainstorm, ThreadNote
from src.routers.tasks import _cards
from src.schemas.thread import (
    FedNote,
    FromBrainstorm,
    ThreadBrainstormOut,
    ThreadCreate,
    ThreadDetail,
    ThreadNoteCreate,
    ThreadNoteOut,
    ThreadNoteUpdate,
    ThreadOut,
    ThreadReorder,
    ThreadStop,
    ThreadTaskAdd,
    ThreadUpdate,
)
from src.services import brainstorm_service, plan_service, thread_service, usage_service

router = APIRouter(tags=["threads"])


def _out(db: Session, threads: list[Thread]) -> list[ThreadOut]:
    ids = [t.id for t in threads]
    line = thread_service.stops(db, ids)
    feeds = dict(db.query(ThreadBrainstorm.thread_id, func.count()).filter(ThreadBrainstorm.thread_id.in_(ids))
                 .group_by(ThreadBrainstorm.thread_id).all()) if ids else {}
    questions = dict(db.query(ThreadNote.thread_id, func.count())
                     .filter(ThreadNote.thread_id.in_(ids), ThreadNote.kind == "question", ThreadNote.resolved.is_(False))
                     .group_by(ThreadNote.thread_id).all()) if ids else {}
    tokens = usage_service.thread_totals(db, ids)
    return [
        ThreadOut(
            id=t.id, title=t.title, goal=t.goal, status=t.status, workspace=t.workspace, summary=t.summary, missing=t.missing,
            summary_updated_at=t.summary_updated_at, summary_by_agent_id=t.summary_by_agent_id,
            created_by_agent_id=t.created_by_agent_id, created_at=t.created_at, updated_at=t.updated_at,
            stops=[ThreadStop(id=s.id, title=s.title, status=s.status) for s in line.get(t.id, [])],
            brainstorms=feeds.get(t.id, 0), open_questions=questions.get(t.id, 0), tokens=tokens.get(t.id),
        )
        for t in threads
    ]


def _detail(db: Session, thread: Thread) -> ThreadDetail:
    feeds = thread_service.brainstorms_of(db, thread.id)
    notes, _, tasks = brainstorm_service._counts(db, [b.id for b in feeds])
    return ThreadDetail(
        **_out(db, [thread])[0].model_dump(),
        tasks=_cards(db, thread_service.tasks_of(db, thread.id)),
        notes=[ThreadNoteOut.model_validate(n) for n in thread_service.notes_of(db, thread.id)],
        fed_by=[ThreadBrainstormOut(id=b.id, title=b.title, notes=notes.get(b.id, 0), tasks=tasks.get(b.id, 0))
                for b in feeds],
        fed_notes=[FedNote(id=n.id, brainstorm_id=n.brainstorm_id, kind=n.kind, text=n.text)
                   for n in thread_service.brainstorm_questions(db, thread.id)],
    )


@router.get("/threads", response_model=list[ThreadOut])
def list_threads(workspace: str | None = None, status: str | None = None, q: str | None = None,
                 db: Session = Depends(get_db)):
    """Threads, most recently active first; `status` is a comma list (active, paused, done, dropped)."""
    statuses = tuple(s.strip() for s in status.split(",") if s.strip()) if status else None
    return _out(db, thread_service.listing(db, workspace, statuses, q))


@router.post("/threads", response_model=ThreadDetail, status_code=201)
def create_thread(payload: ThreadCreate, db: Session = Depends(get_db)):
    thread = thread_service.create(db, payload.title, payload.goal, payload.workspace,
                                   task_ids=payload.task_ids, brainstorm_id=payload.brainstorm_id)
    return _detail(db, thread)


@router.get("/threads/{thread_id}", response_model=ThreadDetail)
def get_thread(thread_id: int, db: Session = Depends(get_db)):
    return _detail(db, thread_service.get(db, thread_id))


@router.get("/threads/{thread_id}/text", response_class=PlainTextResponse)
def thread_text(thread_id: int, db: Session = Depends(get_db)):
    """The thread as an agent sees it."""
    return thread_service.render(db, thread_service.get(db, thread_id))


@router.patch("/threads/{thread_id}", response_model=ThreadDetail)
def update_thread(thread_id: int, payload: ThreadUpdate, db: Session = Depends(get_db)):
    """Rename, change the goal, the status, the summary ("where we are") or what is missing."""
    thread = thread_service.update(db, thread_service.get(db, thread_id), payload.model_dump(exclude_unset=True))
    return _detail(db, thread)


@router.delete("/threads/{thread_id}", status_code=204)
def delete_thread(thread_id: int, db: Session = Depends(get_db)):
    """Delete the thread; its tasks stay on the board."""
    thread_service.delete(db, thread_service.get(db, thread_id))


@router.post("/threads/{thread_id}/tasks", response_model=ThreadDetail)
def add_task(thread_id: int, payload: ThreadTaskAdd, db: Session = Depends(get_db)):
    """Put an existing task on the line, or plan a new one at its end."""
    thread = thread_service.get(db, thread_id)
    if payload.task_id is not None:
        thread_service.add_task(db, thread, plan_service.get_task(db, payload.task_id))
    elif payload.title:
        thread_service.plan(db, thread, [{"title": payload.title, "description": payload.description}])
    else:
        raise plan_service.PlanError("Pass task_id (an existing task) or title (a planned one)")
    return _detail(db, thread)


@router.delete("/threads/{thread_id}/tasks/{task_id}", response_model=ThreadDetail)
def remove_task(thread_id: int, task_id: int, db: Session = Depends(get_db)):
    """Take a task off the line (it stays on the board)."""
    thread = thread_service.get(db, thread_id)
    task = plan_service.get_task(db, task_id)
    if task.thread_id == thread.id:
        thread_service.remove_task(db, task)
    return _detail(db, thread)


@router.post("/threads/{thread_id}/reorder", response_model=ThreadDetail)
def reorder(thread_id: int, payload: ThreadReorder, db: Session = Depends(get_db)):
    thread = thread_service.get(db, thread_id)
    thread_service.reorder(db, thread, payload.ordered_task_ids)
    return _detail(db, thread)


@router.post("/threads/{thread_id}/brainstorms/{brainstorm_id}", response_model=ThreadDetail)
def link_brainstorm(thread_id: int, brainstorm_id: int, db: Session = Depends(get_db)):
    thread = thread_service.get(db, thread_id)
    thread_service.link_brainstorm(db, thread, brainstorm_service.get(db, brainstorm_id))
    return _detail(db, thread)


@router.delete("/threads/{thread_id}/brainstorms/{brainstorm_id}", response_model=ThreadDetail)
def unlink_brainstorm(thread_id: int, brainstorm_id: int, db: Session = Depends(get_db)):
    thread = thread_service.get(db, thread_id)
    thread_service.unlink_brainstorm(db, thread, brainstorm_id)
    return _detail(db, thread)


@router.post("/threads/{thread_id}/notes", response_model=ThreadNoteOut, status_code=201)
def add_note(thread_id: int, payload: ThreadNoteCreate, db: Session = Depends(get_db)):
    """An open question or a decision written by the human."""
    return thread_service.add_note(db, thread_service.get(db, thread_id), payload.kind, payload.text)


@router.patch("/threads/{thread_id}/notes/{note_id}", response_model=ThreadNoteOut)
def update_note(thread_id: int, note_id: int, payload: ThreadNoteUpdate, db: Session = Depends(get_db)):
    thread_service.get(db, thread_id)
    return thread_service.update_note(db, note_id, payload.model_dump(exclude_unset=True))


@router.delete("/threads/{thread_id}/notes/{note_id}", status_code=204)
def delete_note(thread_id: int, note_id: int, db: Session = Depends(get_db)):
    thread_service.get(db, thread_id)
    thread_service.delete_note(db, note_id)


@router.post("/brainstorms/{brainstorm_id}/thread", response_model=ThreadDetail, status_code=201)
def thread_from_brainstorm(brainstorm_id: int, payload: FromBrainstorm, db: Session = Depends(get_db)):
    """Turn a brainstorm into a thread: chosen ideas become planned tasks, questions and decisions move over."""
    thread = thread_service.from_brainstorm(db, brainstorm_service.get(db, brainstorm_id), payload.title,
                                            payload.goal, payload.idea_ids)
    return _detail(db, thread)


@router.get("/brainstorms/{brainstorm_id}/threads", response_model=list[ThreadOut])
def threads_of_brainstorm(brainstorm_id: int, db: Session = Depends(get_db)):
    """The threads a brainstorm feeds."""
    brainstorm_service.get(db, brainstorm_id)
    return _out(db, thread_service.threads_of_brainstorm(db, brainstorm_id))
