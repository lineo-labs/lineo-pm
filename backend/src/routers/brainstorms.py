"""Brainstorm routes: conversations outside tasks, their notes and the work that came out of them."""

from fastapi import APIRouter, Depends, Query
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from src.db.database import get_db
from src.db.models import Brainstorm
from src.schemas.agent import AgentEventOut, SessionOut
from src.schemas.brainstorm import (
    BrainstormNoteCreate,
    BrainstormNoteOut,
    BrainstormNoteUpdate,
    BrainstormOut,
    BrainstormTask,
    BrainstormUpdate,
)
from src.services import brainstorm_service, plan_service, usage_service

router = APIRouter(prefix="/brainstorms", tags=["brainstorms"])


def _out(db: Session, brainstorms: list[Brainstorm]) -> list[BrainstormOut]:
    ids = [b.id for b in brainstorms]
    _, messages, _ = brainstorm_service._counts(db, ids)
    tokens = usage_service.brainstorm_totals(db, ids)
    return [
        BrainstormOut(
            id=b.id, title=b.title, workspace=b.workspace, session=b.session, status=b.status,
            created_at=b.created_at, updated_at=b.updated_at, messages=messages.get(b.id, 0),
            summary=b.summary, distilled_at=b.distilled_at, undistilled=brainstorm_service.undistilled(db, b),
            tokens=tokens.get(b.id),
            notes=[BrainstormNoteOut.model_validate(n) for n in brainstorm_service.notes_of(db, b.id)],
            tasks=[BrainstormTask(id=t.id, title=t.title, status=t.status) for t in brainstorm_service.tasks_from(db, b.id)],
            sessions=[SessionOut(**s) for s in brainstorm_service.sessions(db, b)],
        )
        for b in brainstorms
    ]


@router.get("", response_model=list[BrainstormOut])
def list_brainstorms(workspace: str | None = None, q: str | None = None, since: str | None = None,
                     include_untitled: bool = False, db: Session = Depends(get_db)):
    """Brainstorms, newest first; untitled ones without notes only with `include_untitled`."""
    items = brainstorm_service.listing(db, workspace, q, plan_service.parse_day(since), include_untitled)
    return _out(db, items)


@router.post("/cleanup")
def cleanup(workspace: str | None = None, db: Session = Depends(get_db)):
    """Delete the brainstorms nothing came out of: untitled, no notes, no task, feeding no thread, idle 10 min."""
    return {"deleted": brainstorm_service.cleanup(db, workspace)}


@router.get("/{brainstorm_id}", response_model=BrainstormOut)
def get_brainstorm(brainstorm_id: int, db: Session = Depends(get_db)):
    return _out(db, [brainstorm_service.get(db, brainstorm_id)])[0]


@router.patch("/{brainstorm_id}", response_model=BrainstormOut)
def update_brainstorm(brainstorm_id: int, payload: BrainstormUpdate, db: Session = Depends(get_db)):
    """Rename or archive a brainstorm."""
    brainstorm = brainstorm_service.update(db, brainstorm_service.get(db, brainstorm_id),
                                           payload.model_dump(exclude_unset=True))
    return _out(db, [brainstorm])[0]


@router.delete("/{brainstorm_id}", status_code=204)
def delete_brainstorm(brainstorm_id: int, db: Session = Depends(get_db)):
    """Delete a brainstorm with its notes and conversation (the tasks that came out of it stay)."""
    brainstorm_service.delete(db, brainstorm_service.get(db, brainstorm_id))


@router.post("/{brainstorm_id}/notes", response_model=BrainstormNoteOut, status_code=201)
def add_note(brainstorm_id: int, payload: BrainstormNoteCreate, db: Session = Depends(get_db)):
    """A note written by the human."""
    note = brainstorm_service.add_notes(db, brainstorm_service.get(db, brainstorm_id), [payload.model_dump()])[0]
    db.commit()
    db.refresh(note)
    return note


@router.patch("/{brainstorm_id}/notes/{note_id}", response_model=BrainstormNoteOut)
def update_note(brainstorm_id: int, note_id: int, payload: BrainstormNoteUpdate, db: Session = Depends(get_db)):
    """Edit a note, mark a question answered or an idea superseded."""
    return brainstorm_service.update_note(db, brainstorm_service.get(db, brainstorm_id), note_id,
                                          payload.model_dump(exclude_unset=True))


@router.delete("/{brainstorm_id}/notes/{note_id}", status_code=204)
def delete_note(brainstorm_id: int, note_id: int, db: Session = Depends(get_db)):
    brainstorm_service.delete_note(db, brainstorm_service.get(db, brainstorm_id), note_id)


@router.get("/{brainstorm_id}/conversation", response_model=list[AgentEventOut])
def brainstorm_conversation(brainstorm_id: int, thinking: bool = Query(False), db: Session = Depends(get_db)):
    brainstorm_service.get(db, brainstorm_id)
    return brainstorm_service.conversation(db, brainstorm_id, thinking)


@router.get("/{brainstorm_id}/conversation.md", response_class=PlainTextResponse)
def brainstorm_text(brainstorm_id: int, thinking: bool = Query(False), db: Session = Depends(get_db)):
    """Notes, tasks and conversation as readable text."""
    return brainstorm_service.render(db, brainstorm_service.get(db, brainstorm_id), True, thinking)
