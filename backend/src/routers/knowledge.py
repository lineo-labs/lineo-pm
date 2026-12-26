"""Knowledge routes: pages by topic (written by agents), their Markdown export."""

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func
from sqlalchemy.orm import Session

from src.db.database import get_db
from src.db.models import KnowledgePage, PageItem, Task
from src.services import knowledge_service, plan_service, thread_service

router = APIRouter(tags=["knowledge"])


class PageItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    kind: str
    text: str
    resolved: bool
    task_id: Optional[int] = None
    brainstorm_id: Optional[int] = None
    created_at: datetime


class PageRevisionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: Optional[int] = None
    agent_id: Optional[int] = None
    change: str
    created_at: datetime


class PageTask(BaseModel):
    id: int
    title: str
    status: str


class PageOut(BaseModel):
    id: int
    title: str
    workspace: Optional[str] = None
    what: Optional[str] = None
    how: Optional[str] = None
    outdated: bool = False
    created_at: datetime
    updated_at: datetime
    updated_by_agent_id: Optional[int] = None
    updated_by_task_id: Optional[int] = None
    items: int = 0
    tasks: int = 0


class PageDetail(PageOut):
    item_list: list[PageItemOut] = []
    revisions: list[PageRevisionOut] = []
    task_list: list[PageTask] = []


class PageUpdate(BaseModel):
    outdated: bool


class DecisionOut(BaseModel):
    text: str
    source: str  # page, thread or brainstorm
    source_id: int
    source_title: Optional[str] = None
    workspace: Optional[str] = None
    task_id: Optional[int] = None
    created_at: datetime


def _out(db: Session, pages: list[KnowledgePage]) -> list[PageOut]:
    ids = [p.id for p in pages]
    items = dict(db.query(PageItem.page_id, func.count()).filter(PageItem.page_id.in_(ids))
                 .group_by(PageItem.page_id).all()) if ids else {}
    return [PageOut(id=p.id, title=p.title, workspace=p.workspace, what=p.what, how=p.how,
                    outdated=bool(p.outdated), created_at=p.created_at,
                    updated_at=p.updated_at, updated_by_agent_id=p.updated_by_agent_id,
                    updated_by_task_id=p.updated_by_task_id, items=items.get(p.id, 0),
                    tasks=len(knowledge_service.task_ids_of(db, p.id)))
            for p in pages]


@router.get("/knowledge", response_model=list[PageOut])
def list_pages(workspace: str | None = None, q: str | None = None, db: Session = Depends(get_db)):
    """Pages by title; `q` finds the ones about a topic."""
    return _out(db, knowledge_service.listing(db, workspace, q))


@router.get("/knowledge/export.md", response_class=PlainTextResponse)
def export_all(workspace: str | None = None, db: Session = Depends(get_db)):
    """Every page of the workspace in one Markdown document."""
    return PlainTextResponse(knowledge_service.markdown_all(db, workspace), media_type="text/markdown; charset=utf-8")


@router.get("/knowledge/{page_id}", response_model=PageDetail)
def get_page(page_id: int, db: Session = Depends(get_db)):
    page = knowledge_service.get(db, page_id)
    ids = knowledge_service.task_ids_of(db, page.id)
    tasks = {t.id: t for t in db.query(Task).filter(Task.id.in_(ids))} if ids else {}
    return PageDetail(
        **_out(db, [page])[0].model_dump(),
        item_list=[PageItemOut.model_validate(i) for i in knowledge_service.items_of(db, page.id)],
        revisions=[PageRevisionOut.model_validate(r) for r in knowledge_service.revisions_of(db, page.id)],
        task_list=[PageTask(id=t.id, title=t.title, status=t.status) for i in ids if (t := tasks.get(i))],
    )


@router.get("/knowledge/{page_id}/markdown", response_class=PlainTextResponse)
def page_markdown(page_id: int, db: Session = Depends(get_db)):
    page = knowledge_service.get(db, page_id)
    return PlainTextResponse(knowledge_service.markdown(db, page), media_type="text/markdown; charset=utf-8")


@router.patch("/knowledge/{page_id}", response_model=PageOut)
def update_page(page_id: int, payload: PageUpdate, db: Session = Depends(get_db)):
    """Set a page aside because it no longer holds, or bring it back."""
    return _out(db, [knowledge_service.set_outdated(db, knowledge_service.get(db, page_id), payload.outdated)])[0]


@router.get("/decisions", response_model=list[DecisionOut])
def list_decisions(workspace: str | None = None, db: Session = Depends(get_db)):
    """Decisions that still hold, from pages, threads and brainstorms, newest first."""
    return knowledge_service.decisions(db, workspace)


@router.delete("/knowledge/{page_id}", status_code=204)
def delete_page(page_id: int, db: Session = Depends(get_db)):
    """Delete a page (agents write pages; the human can remove one)."""
    knowledge_service.delete(db, knowledge_service.get(db, page_id))


@router.get("/tasks/{task_id}/pages", response_model=list[PageOut])
def task_pages(task_id: int, db: Session = Depends(get_db)):
    """Pages a task created or updated."""
    plan_service.get_task(db, task_id)
    return _out(db, knowledge_service.pages_of_task(db, task_id))


@router.get("/threads/{thread_id}/pages", response_model=list[PageOut])
def thread_pages(thread_id: int, db: Session = Depends(get_db)):
    """Pages the tasks of a thread created or updated: nobody links them by hand."""
    thread_service.get(db, thread_id)
    return _out(db, knowledge_service.pages_of_tasks(db, [t.id for t in thread_service.tasks_of(db, thread_id)]))
