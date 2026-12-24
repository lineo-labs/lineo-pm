"""Board routes: tasks, their agents, activity feed, messages and live streams."""

import asyncio
import json

from fastapi import APIRouter, Depends, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import PlainTextResponse, StreamingResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from src.db.database import SessionLocal, get_db
from src.db.models import Activity, Agent, AgentEvent, Message, Task, Thread
from src.schemas.agent import AgentEventOut, AgentOut, MessageCreate, MessageOut, SessionOut
from src.schemas.task import (
    LabelOut,
    LabelValue,
    TaskCard,
    TaskCreate,
    TaskMerge,
    TaskOut,
    TaskTiming,
    TaskUpdate,
)
from src.services import brainstorm_service, digest_service, plan_service, thread_service, usage_service

router = APIRouter(tags=["tasks"])


def _cards(db: Session, tasks: list[Task]) -> list[TaskCard]:
    ids = [t.id for t in tasks]
    activities = (
        db.query(Activity)
        .filter(Activity.task_id.in_(ids), Activity.deleted_at_version.is_(None))
        .order_by(Activity.order_index)
        .all()
        if ids else []
    )
    agents = db.query(Agent).filter(Agent.task_id.in_(ids)).all() if ids else []
    labels = plan_service.task_labels(db, ids)
    timing = plan_service.task_timing(db, ids)
    thread_ids = {t.thread_id for t in tasks if t.thread_id}
    thread_titles = dict(db.query(Thread.id, Thread.title).filter(Thread.id.in_(thread_ids)).all()) if thread_ids else {}
    tokens = usage_service.totals(db, ids)
    cards = []
    for task in tasks:
        own = [a for a in activities if a.task_id == task.id]
        current = next((a for a in own if a.status == "in_progress"), None)
        cards.append(TaskCard(
            **TaskOut.model_validate(task).model_dump(),
            activities_total=len(own),
            activities_done=sum(1 for a in own if a.status == "done"),
            current_activity=current.title if current else None,
            waiting_approval=sum(1 for a in own if a.approval_status == "pending"),
            agent_ids=[a.id for a in agents if a.task_id == task.id],
            labels=[LabelOut.model_validate(label) for label in labels.get(task.id, [])],
            elapsed_seconds=round(timing.get(task.id, {}).get("elapsed", 0)),
            work_seconds=round(timing.get(task.id, {}).get("work", 0)),
            agent_seconds=round(timing.get(task.id, {}).get("agent", 0)),
            thread_title=thread_titles.get(task.thread_id),
            tokens=tokens.get(task.id),
        ))
    return cards


@router.get("/tasks", response_model=list[TaskCard])
def list_tasks(
    workspace: str | None = None,
    status: str | None = None,
    label: list[str] = Query(default=[]),
    db: Session = Depends(get_db),
):
    """The board: every task with a digest of its activities, agents and labels.

    `label=branch:main` filters (repeatable: AND across keys, OR among values of one key).
    """
    statuses = tuple(status.split(",")) if status else None
    labels = [parsed for raw in label if (parsed := plan_service.parse_label(raw))]
    return _cards(db, plan_service.board(db, workspace, statuses, labels))


@router.get("/labels/{key}", response_model=list[LabelValue])
def label_values(key: str, workspace: str | None = None, db: Session = Depends(get_db)):
    """Values of a label (e.g. branch) with their number of tasks, for filters."""
    return [LabelValue(value=v, count=n) for v, n in plan_service.label_values(db, key, workspace)]


@router.post("/tasks", response_model=TaskOut, status_code=201)
def create_task(payload: TaskCreate, db: Session = Depends(get_db)):
    """A task written by the human: agents pick it up from the board."""
    return plan_service.create_task(
        db, payload.title, payload.description, payload.workspace,
        activities=[a.model_dump() for a in payload.activities],
    )


@router.get("/tasks/{task_id}", response_model=TaskCard)
def get_task(task_id: int, db: Session = Depends(get_db)):
    """A task with its labels and digest (the same shape as a board card)."""
    return _cards(db, [plan_service.get_task(db, task_id)])[0]


@router.get("/tasks/{task_id}/timing", response_model=TaskTiming)
def task_timing(task_id: int, db: Session = Depends(get_db)):
    """Time spent on the task, per agent (subagents included) and per activity."""
    plan_service.get_task(db, task_id)
    t = plan_service.task_timing(db, [task_id])[task_id]
    return TaskTiming(
        elapsed_seconds=round(t["elapsed"]), work_seconds=round(t["work"]), agent_seconds=round(t["agent"]),
        per_agent={k: round(v) for k, v in t["per_agent"].items()},
        per_activity={k: round(v) for k, v in t["per_activity"].items()},
    )


@router.get("/tasks/{task_id}/text", response_class=PlainTextResponse)
def get_task_text(task_id: int, db: Session = Depends(get_db)):
    """The task rendered as the text agents see."""
    return plan_service.render_task(db, plan_service.get_task(db, task_id))


@router.put("/tasks/{task_id}", response_model=TaskOut)
def update_task(task_id: int, payload: TaskUpdate, db: Session = Depends(get_db)):
    """Edit title / description / workspace; `brainstorm_id` links the task to a brainstorm (null unlinks)."""
    fields = payload.model_dump(exclude_unset=True)
    task = plan_service.get_task(db, task_id)
    if "brainstorm_id" in fields:
        task = brainstorm_service.link_task(db, task, fields.pop("brainstorm_id"))
    if "thread_id" in fields:
        task = thread_service.set_thread(db, task, fields.pop("thread_id"))
    return plan_service.edit_task(db, task, fields) if fields else task


@router.delete("/tasks/{task_id}", status_code=204)
def delete_task(task_id: int, db: Session = Depends(get_db)):
    plan_service.delete_task(db, plan_service.get_task(db, task_id))
    return None


@router.post("/tasks/{task_id}/pause", response_model=TaskOut)
def pause_task(task_id: int, db: Session = Depends(get_db)):
    """Agents on the task stop and wait until it is resumed."""
    return plan_service.set_task_status(db, plan_service.get_task(db, task_id), "paused")


@router.post("/tasks/{task_id}/resume", response_model=TaskOut)
def resume_task(task_id: int, db: Session = Depends(get_db)):
    return plan_service.resume_task(db, plan_service.get_task(db, task_id))


@router.post("/tasks/{task_id}/cancel", response_model=TaskOut)
def cancel_task(task_id: int, db: Session = Depends(get_db)):
    """Stop the task: its agents stop working on it."""
    return plan_service.set_task_status(db, plan_service.get_task(db, task_id), "cancelled")


@router.post("/tasks/{task_id}/reopen", response_model=TaskOut)
def reopen_task(task_id: int, db: Session = Depends(get_db)):
    return plan_service.set_task_status(db, plan_service.get_task(db, task_id), "todo")


@router.get("/tasks/{task_id}/similar", response_model=list[TaskCard])
def similar_tasks(task_id: int, db: Session = Depends(get_db)):
    """Open tasks of the same workspace that look like the same work (merge candidates)."""
    task = plan_service.get_task(db, task_id)
    return _cards(db, plan_service.similar_tasks(db, task.title, task.workspace, exclude_id=task.id,
                                                 description=task.description))


@router.post("/tasks/{task_id}/merge", response_model=TaskOut)
def merge_task(task_id: int, payload: TaskMerge, db: Session = Depends(get_db)):
    """Merge this task into `into_task_id`: activities, history, messages and agents move; this task is deleted."""
    source = plan_service.get_task(db, task_id)
    return plan_service.merge_task(db, source, plan_service.get_task(db, payload.into_task_id))


@router.get("/digest")
def digest(days: int = Query(1, ge=1, le=90), workspace: str | None = None, db: Session = Depends(get_db)):
    """What changed in the last `days` days: threads that moved, tasks, decisions, knowledge, discussions."""
    return digest_service.digest(db, days, workspace)


@router.get("/digest.md", response_class=PlainTextResponse)
def digest_markdown(days: int = Query(1, ge=1, le=90), workspace: str | None = None, db: Session = Depends(get_db)):
    return PlainTextResponse(digest_service.markdown(digest_service.digest(db, days, workspace)),
                             media_type="text/markdown; charset=utf-8")


@router.get("/workspaces", response_model=list[str])
def list_workspaces(db: Session = Depends(get_db)):
    rows = db.query(Task.workspace).filter(Task.workspace.isnot(None)).distinct().all()
    return sorted(r[0] for r in rows)


@router.get("/agents", response_model=list[AgentOut])
def list_all_agents(db: Session = Depends(get_db)):
    """Every agent, for the board (avatars on cards, live status)."""
    return db.query(Agent).order_by(Agent.id.asc()).all()


@router.get("/tasks/{task_id}/agents", response_model=list[AgentOut])
def list_agents(task_id: int, db: Session = Depends(get_db)):
    """Agents that work or worked on the task; build the tree via `parent_agent_id`."""
    plan_service.get_task(db, task_id)
    worked = {a.assignee_agent_id for a in plan_service.task_activities(db, task_id) if a.assignee_agent_id}
    return (
        db.query(Agent)
        .filter((Agent.task_id == task_id) | Agent.id.in_(worked))
        .order_by(Agent.id.asc())
        .all()
    )


def _events(db: Session, task_id: int | None, after_id: int, limit: int, activity_id: int | None = None):
    query = db.query(AgentEvent)
    if task_id is not None:
        query = query.filter(AgentEvent.task_id == task_id)
    if activity_id is not None:
        query = query.filter(AgentEvent.activity_id == activity_id)
    if after_id:
        return query.filter(AgentEvent.id > after_id).order_by(AgentEvent.id.asc()).limit(limit).all()
    return query.order_by(AgentEvent.id.desc()).limit(limit).all()


@router.get("/events", response_model=list[AgentEventOut])
def list_all_events(after_id: int = Query(0, ge=0), limit: int = Query(200, ge=1, le=1000),
                    db: Session = Depends(get_db)):
    """Global activity feed across all tasks, newest first."""
    return _events(db, None, after_id, limit)


@router.get("/tasks/{task_id}/events", response_model=list[AgentEventOut])
def list_events(task_id: int, after_id: int = Query(0, ge=0), limit: int = Query(300, ge=1, le=2000),
                activity_id: int | None = None, db: Session = Depends(get_db)):
    """Task activity feed, newest first; `activity_id` narrows it to one activity."""
    return _events(db, task_id, after_id, limit, activity_id)


@router.get("/tasks/{task_id}/usage")
def task_usage(task_id: int, db: Session = Depends(get_db)):
    """Tokens the task cost: total, per activity, per agent and model, and Lineo's share.

    `lineo_in` is context Lineo added (session start, notices, tool results), `lineo_out` what agents
    wrote to its tools — both estimated from the text.
    """
    plan_service.get_task(db, task_id)
    return usage_service.breakdown(db, task_id)


@router.get("/tasks/{task_id}/sessions", response_model=list[SessionOut])
def task_sessions(task_id: int, db: Session = Depends(get_db)):
    """The client sessions that worked on the task: the one that started it, then those that resumed it."""
    return plan_service.task_sessions(db, plan_service.get_task(db, task_id))


@router.get("/tasks/{task_id}/conversation", response_model=list[AgentEventOut])
def task_conversation(task_id: int, activity_id: int | None = None, thinking: bool = False,
                      db: Session = Depends(get_db)):
    """The session conversation behind the task (or one activity): requests and replies, oldest first."""
    plan_service.get_task(db, task_id)
    return plan_service.conversation(db, task_id, activity_id, thinking)


@router.get("/tasks/{task_id}/conversation.md", response_class=PlainTextResponse)
def task_conversation_text(task_id: int, activity_id: int | None = None, thinking: bool = False,
                           db: Session = Depends(get_db)):
    """The same conversation as readable text."""
    task = plan_service.get_task(db, task_id)
    activity = plan_service.get_activity(db, activity_id, task_id) if activity_id else None
    return plan_service.render_conversation(db, task, plan_service.conversation(db, task_id, activity_id, thinking),
                                            activity)


@router.get("/tasks/{task_id}/messages", response_model=list[MessageOut])
def list_messages(task_id: int, db: Session = Depends(get_db)):
    return db.query(Message).filter(Message.task_id == task_id).order_by(Message.id.asc()).all()


@router.post("/tasks/{task_id}/messages", response_model=MessageOut, status_code=201)
def send_message(task_id: int, payload: MessageCreate, db: Session = Depends(get_db)):
    """Message from the human to one agent of the task, or to all of them."""
    return plan_service.send_message(db, task_id, payload.body, to_agent_id=payload.to_agent_id,
                                     activity_id=payload.activity_id)


# --------------------------------------------------------------------------- live streams (SSE)

def _snapshot(task_id: int | None, after_id: int) -> tuple[str | None, str, list[dict]]:
    db = SessionLocal()
    try:
        if task_id is not None:
            task = db.get(Task, task_id)
            if task is None:
                return None, "", []
            state = f"{task.version}:{task.status}"
            agents = db.query(func.count(Agent.id), func.max(Agent.last_seen)).filter(Agent.task_id == task_id).one()
        else:
            board = db.query(func.count(Task.id), func.max(Task.updated_at)).one()
            state = f"{board[0]}:{board[1]}"
            agents = db.query(func.count(Agent.id), func.max(Agent.last_seen)).one()
        query = db.query(AgentEvent).filter(AgentEvent.id > after_id)
        if task_id is not None:
            query = query.filter(AgentEvent.task_id == task_id)
        events = query.order_by(AgentEvent.id.asc()).limit(200).all()
        return (
            state,
            f"{agents[0]}:{agents[1]}",
            [AgentEventOut.model_validate(e).model_dump(mode="json") for e in events],
        )
    finally:
        db.close()


def _stream(request: Request, task_id: int | None, after_id: int) -> StreamingResponse:
    """SSE with `state` (refetch the task / board), `agents` and `activity` events."""

    async def generator():
        cursor = after_id
        last_state = last_agents = None
        tick = 0
        yield "retry: 2000\n\n"
        while not await request.is_disconnected():
            # a real event now and then, so the client can tell a quiet stream from a stuck one
            if tick % 5 == 0:
                yield "event: ping\ndata: {}\n\n"
            tick += 1
            state, agents_stamp, events = await run_in_threadpool(_snapshot, task_id, cursor)
            if state is None:
                yield 'event: error\ndata: {"detail": "Task not found"}\n\n'
                return
            if state != last_state:
                last_state = state
                yield f"event: state\ndata: {json.dumps({'state': state})}\n\n"
            if agents_stamp != last_agents:
                last_agents = agents_stamp
                yield "event: agents\ndata: {}\n\n"
            for event in events:
                cursor = event["id"]
                yield f"id: {cursor}\nevent: activity\ndata: {json.dumps(event)}\n\n"
            yield ": keepalive\n\n"
            await asyncio.sleep(1)

    return StreamingResponse(generator(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.get("/stream")
async def board_stream(request: Request, after_id: int = Query(0, ge=0)):
    return _stream(request, None, after_id)


@router.get("/tasks/{task_id}/stream")
async def task_stream(task_id: int, request: Request, after_id: int = Query(0, ge=0)):
    return _stream(request, task_id, after_id)
