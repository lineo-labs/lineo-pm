"""Activity routes: the ordered steps of a task, as edited by the human."""

import csv
import io

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from src.db.database import get_db
from src.schemas.task import ActivityCreate, ActivityOut, ActivityReject, ActivityReorder, ActivityUpdate
from src.services import plan_service

router = APIRouter(prefix="/tasks/{task_id}/activities", tags=["activities"])


@router.get("", response_model=list[ActivityOut])
def list_activities(task_id: int, db: Session = Depends(get_db)):
    plan_service.get_task(db, task_id)
    return plan_service.task_activities(db, task_id)


@router.post("", response_model=ActivityOut, status_code=201)
def create_activity(task_id: int, payload: ActivityCreate, db: Session = Depends(get_db)):
    return plan_service.create_activity(db, task_id, payload.title, payload.description,
                                        after_activity_id=payload.after_activity_id, checkpoint=payload.checkpoint)


@router.post("/reorder", response_model=list[ActivityOut])
def reorder_activities(task_id: int, payload: ActivityReorder, db: Session = Depends(get_db)):
    return plan_service.reorder_activities(db, task_id, payload.ordered_ids)


@router.get("/export")
def export_activities_csv(task_id: int, db: Session = Depends(get_db)):
    task = plan_service.get_task(db, task_id)
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["#", "id", "title", "description", "status", "assignee_agent_id", "actual_start", "actual_end",
                     "result"])
    for index, a in enumerate(plan_service.task_activities(db, task_id), start=1):
        writer.writerow([
            index, a.id, a.title, a.description or "", a.status, a.assignee_agent_id or "",
            a.actual_start.isoformat() if a.actual_start else "",
            a.actual_end.isoformat() if a.actual_end else "",
            a.result or "",
        ])
    output.seek(0)
    filename = f"{task.title.replace(' ', '_')[:60]}_activities.csv"
    return StreamingResponse(iter([output.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/{activity_id}", response_model=ActivityOut)
def get_activity(task_id: int, activity_id: int, db: Session = Depends(get_db)):
    return plan_service.get_activity(db, activity_id, task_id)


@router.put("/{activity_id}", response_model=ActivityOut)
def update_activity(task_id: int, activity_id: int, payload: ActivityUpdate, db: Session = Depends(get_db)):
    """Edit an activity. Agents on the task are notified on their next action."""
    activity = plan_service.get_activity(db, activity_id, task_id)
    return plan_service.edit_activity(db, activity, payload.model_dump(exclude_unset=True))


@router.delete("/{activity_id}", status_code=204)
def delete_activity(task_id: int, activity_id: int, db: Session = Depends(get_db)):
    plan_service.delete_activity(db, plan_service.get_activity(db, activity_id, task_id))
    return None


@router.post("/{activity_id}/approve", response_model=ActivityOut)
def approve_activity(task_id: int, activity_id: int, db: Session = Depends(get_db)):
    """Approve a checkpoint: the waiting agent starts the activity."""
    return plan_service.approve_activity(db, plan_service.get_activity(db, activity_id, task_id))


@router.post("/{activity_id}/reject", response_model=ActivityOut)
def reject_activity(task_id: int, activity_id: int, payload: ActivityReject, db: Session = Depends(get_db)):
    return plan_service.reject_activity(db, plan_service.get_activity(db, activity_id, task_id), payload.note)
