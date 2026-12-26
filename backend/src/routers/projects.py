"""Project routes: what a workspace is (written by an agent or the human) and the map its agents get."""

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from src.db.database import get_db
from src.db.models import Agent, Project
from src.services import map_service, usage_service

router = APIRouter(tags=["project"])


class ProjectOut(BaseModel):
    workspace: str
    about: Optional[str] = None
    about_limit: int = map_service.MAX_ABOUT
    updated_at: Optional[datetime] = None
    updated_by: Optional[str] = None  # agent name, empty when the human wrote it
    map: str
    map_tokens: int
    map_budget: int = map_service.MAP_BUDGET


class ProjectIn(BaseModel):
    workspace: str
    about: str


def _out(db: Session, workspace: str) -> ProjectOut:
    project = db.get(Project, workspace)
    author = db.get(Agent, project.updated_by_agent_id) if project and project.updated_by_agent_id else None
    text = map_service.render_map(db, workspace)
    return ProjectOut(workspace=workspace, about=project.about if project else None,
                      updated_at=project.updated_at if project else None, updated_by=author.name if author else None,
                      map=text, map_tokens=usage_service.estimate(text))


@router.get("/project", response_model=ProjectOut)
def get_project(workspace: str, db: Session = Depends(get_db)):
    """A workspace's description and its map, as agents get it at session start."""
    return _out(db, workspace)


@router.put("/project", response_model=ProjectOut)
def describe_project(body: ProjectIn, db: Session = Depends(get_db)):
    """Write what a workspace is, as the human: the next sessions read it."""
    map_service.describe(db, body.workspace.strip(), body.about)
    return _out(db, body.workspace.strip())
