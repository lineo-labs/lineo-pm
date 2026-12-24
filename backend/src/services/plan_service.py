"""Core board logic shared by the REST API, the MCP server and agent hooks.

The board is a list of tasks. A task holds an ordered list of activities.
Every change to a task or its activities bumps `Task.version` and stamps the
touched activity, so `changes_since` can tell an agent what moved since the
version it last saw. The human can pause, resume or stop (cancel) a task;
agents working on it are then held by the hooks until the human decides.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher

from sqlalchemy import func, or_, update
from sqlalchemy.orm import Session

from src.db.models import Activity, Agent, AgentEvent, Brainstorm, BrainstormNote, Message, Task, TaskLabel
from src.db.models.activity import ACTIVITY_STATUSES
from src.db.models.task import TASK_STATUSES


class PlanError(Exception):
    """Domain error carrying an HTTP-like status code."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class NotFound(PlanError):
    def __init__(self, message: str):
        super().__init__(message, 404)


class Conflict(PlanError):
    def __init__(self, message: str):
        super().__init__(message, 409)


OPEN_TASK_STATUSES = ("todo", "in_progress", "paused")


# --------------------------------------------------------------------------- helpers

def get_task(db: Session, task_id: int) -> Task:
    task = db.get(Task, task_id)
    if task is None:
        raise NotFound(f"Task {task_id} not found")
    return task


def get_activity(db: Session, activity_id: int, task_id: int | None = None) -> Activity:
    activity = db.get(Activity, activity_id)
    if activity is None or activity.deleted_at_version is not None:
        raise NotFound(f"Activity {activity_id} not found")
    if task_id is not None and activity.task_id != task_id:
        raise NotFound(f"Activity {activity_id} not found in task {task_id}")
    return activity


def task_activities(db: Session, task_id: int) -> list[Activity]:
    """Live activities of a task, in order."""
    return (
        db.query(Activity)
        .filter(Activity.task_id == task_id, Activity.deleted_at_version.is_(None))
        .order_by(Activity.order_index.asc(), Activity.id.asc())
        .all()
    )


def _bump(task: Task) -> int:
    task.version = (task.version or 0) + 1
    task.updated_at = datetime.utcnow()
    return task.version


def _stamp(activity: Activity, version: int, agent: Agent | None) -> None:
    activity.changed_at_version = version
    activity.changed_by = "agent" if agent else "human"
    activity.changed_by_agent_id = agent.id if agent else None


def log_event(
    db: Session,
    type: str,
    summary: str,
    agent: Agent | None = None,
    task_id: int | None = None,
    activity_id: int | None = None,
    payload: dict | None = None,
    ts: datetime | None = None,
    brainstorm_id: int | None = None,
) -> AgentEvent:
    """Record an event; it goes on the agent's task unless it belongs to a brainstorm."""
    if task_id is None and agent is not None and brainstorm_id is None:
        task_id = agent.task_id
    event = AgentEvent(
        task_id=task_id,
        agent_id=agent.id if agent else None,
        activity_id=activity_id,
        brainstorm_id=brainstorm_id,
        type=type,
        summary=summary,
        payload=payload or {},
        ts=ts or datetime.utcnow(),
    )
    db.add(event)
    return event


def _who(agent: Agent | None) -> str:
    return agent.name if agent else "human"


def _renumber(items: list[Activity]) -> None:
    for index, item in enumerate(items, start=1):
        item.order_index = index


# --------------------------------------------------------------------------- tasks (board)

def board(
    db: Session,
    workspace: str | None = None,
    statuses: tuple[str, ...] | None = None,
    labels: list[tuple[str, str]] | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
) -> list[Task]:
    """Tasks, newest first. `labels` filters with AND across keys and OR among values of one key;
    `since` / `until` bound the last update (`until` excluded)."""
    query = db.query(Task)
    if workspace:
        query = query.filter(Task.workspace == workspace)
    if statuses:
        query = query.filter(Task.status.in_(statuses))
    if since:
        query = query.filter(Task.updated_at >= since)
    if until:
        query = query.filter(Task.updated_at < until)
    by_key: dict[str, set[str]] = {}
    for key, value in labels or []:
        by_key.setdefault(key, set()).add(value)
    for key, values in by_key.items():
        query = query.filter(Task.id.in_(
            db.query(TaskLabel.task_id).filter(TaskLabel.key == key, TaskLabel.value.in_(values))
        ))
    return query.order_by(Task.updated_at.desc(), Task.id.desc()).all()


STATUS_GROUPS = {"open": OPEN_TASK_STATUSES, "finished": ("done", "cancelled"), "all": TASK_STATUSES}


def parse_statuses(raw: str | None) -> tuple[str, ...]:
    """`"open"` (default), `"finished"`, `"all"` or a comma list of task statuses."""
    statuses: list[str] = []
    for part in (raw or "open").split(","):
        part = part.strip().lower()
        if not part:
            continue
        group = STATUS_GROUPS.get(part, (part,))
        for status in group:
            if status not in TASK_STATUSES:
                raise PlanError(f"Invalid status '{part}', expected open, finished, all or one of "
                                f"{', '.join(TASK_STATUSES)}")
            if status not in statuses:
                statuses.append(status)
    return tuple(statuses) or OPEN_TASK_STATUSES


def parse_day(raw: str | None, end: bool = False) -> datetime | None:
    """An ISO date or datetime; a bare date as `end` bound covers that whole day."""
    if not raw:
        return None
    try:
        value = datetime.fromisoformat(raw.strip())
    except ValueError as exc:
        raise PlanError(f"Invalid date '{raw}', expected YYYY-MM-DD or an ISO datetime") from exc
    if value.tzinfo:
        value = value.astimezone(timezone.utc).replace(tzinfo=None)
    if end and len(raw.strip()) == 10:
        value += timedelta(days=1)
    return value


# --------------------------------------------------------------------------- labels

AUTO_LABEL_KEYS = ("branch", "model", "client", "session")


def root_session(db: Session, agent: Agent) -> str:
    """The client session id of the agent's master (subagents belong to their master's session)."""
    root, seen = agent, set()
    while root.parent_agent_id and root.parent_agent_id not in seen:
        seen.add(root.id)
        parent = db.get(Agent, root.parent_agent_id)
        if parent is None:
            break
        root = parent
    return root.key.split(":")[0]


def sessions_of(db: Session, items, first_session: str | None = None) -> list[dict]:
    """The client sessions behind `items` ((agent_id, ts, is_message) tuples), in order of appearance.

    `first_session` (e.g. the one that created the work) comes first even before it shows up in the
    items. Each session: id, client, first/last time, number of messages; `started_it` for the first.
    """
    agents: dict[int, Agent | None] = {}
    seen: dict[str, dict] = {}
    for agent_id, ts, is_message in items:
        if agent_id is None:
            continue
        if agent_id not in agents:
            agents[agent_id] = db.get(Agent, agent_id)
        agent = agents[agent_id]
        if agent is None:
            continue
        key = root_session(db, agent)
        item = seen.get(key)
        if item is None:
            root = db.query(Agent).filter(Agent.key == key).first() or agent
            item = seen[key] = {"session": key, "client": root.kind, "first": ts, "last": ts, "messages": 0}
        item["first"], item["last"] = min(item["first"], ts), max(item["last"], ts)
        item["messages"] += 1 if is_message else 0
    ordered = sorted(seen.values(), key=lambda s: (s["session"] != first_session, s["first"]))
    for index, item in enumerate(ordered):
        item["started_it"] = index == 0
    return ordered


def render_sessions(sessions: list[dict]) -> str:
    return "Sessions: " + " · ".join(
        f"{s['session']} ({'started it' if s['started_it'] else 'continued'}, {s['first']:%Y-%m-%d %H:%M})"
        for s in sessions)


def task_sessions(db: Session, task: Task) -> list[dict]:
    """The sessions that worked on a task: the one that started it, then those that resumed it."""
    rows = db.query(AgentEvent.agent_id, AgentEvent.ts, AgentEvent.type).filter(AgentEvent.task_id == task.id)
    creator = db.get(Agent, task.created_by_agent_id) if task.created_by_agent_id else None
    return sessions_of(db, ((agent_id, ts, kind in ("prompt", "said")) for agent_id, ts, kind in rows),
                       root_session(db, creator) if creator else None)


def parse_label(raw: str) -> tuple[str, str] | None:
    """`"branch:main"` -> ("branch", "main"); a bare value becomes a topic."""
    raw = raw.strip()
    if not raw:
        return None
    key, sep, value = raw.partition(":")
    if not sep:
        key, value = "topic", raw
    key, value = key.strip().lower()[:64], value.strip()[:255]
    return (key, value) if key and value else None


def add_labels(db: Session, task: Task, labels: list[tuple[str, str]], source: str = "auto") -> bool:
    """Add labels that the task doesn't have yet; True if any was added."""
    existing = {(label.key, label.value) for label in db.query(TaskLabel).filter(TaskLabel.task_id == task.id)}
    added = False
    for key, value in labels:
        if not key or not value or (key, value) in existing:
            continue
        db.add(TaskLabel(task_id=task.id, key=key, value=value, source=source, created_at=datetime.utcnow()))
        existing.add((key, value))
        added = True
    if added:
        task.updated_at = datetime.utcnow()
        db.flush()
    return added


def task_labels(db: Session, task_ids: list[int]) -> dict[int, list[TaskLabel]]:
    if not task_ids:
        return {}
    out: dict[int, list[TaskLabel]] = {}
    for label in db.query(TaskLabel).filter(TaskLabel.task_id.in_(task_ids)).order_by(TaskLabel.key, TaskLabel.id):
        out.setdefault(label.task_id, []).append(label)
    return out


def label_values(db: Session, key: str, workspace: str | None = None) -> list[tuple[str, int]]:
    """Values of a label key with the number of tasks, most used first."""
    query = db.query(TaskLabel.value, func.count(TaskLabel.task_id)).filter(TaskLabel.key == key)
    if workspace:
        query = query.join(Task, Task.id == TaskLabel.task_id).filter(Task.workspace == workspace)
    rows = query.group_by(TaskLabel.value).all()
    return sorted(((v, n) for v, n in rows), key=lambda x: (-x[1], x[0]))


def auto_label(db: Session, agent: Agent, task: Task | None = None) -> None:
    """Label the agent's task with the agent's branch, model and client."""
    task = task or (db.get(Task, agent.task_id) if agent.task_id else None)
    if task is None:
        return
    labels = [("branch", agent.branch), ("model", agent.model), ("client", agent.kind),
              ("session", root_session(db, agent))]
    add_labels(db, task, [(k, v) for k, v in labels if v], source="auto")


def create_task(
    db: Session,
    title: str,
    description: str | None = None,
    workspace: str | None = None,
    agent: Agent | None = None,
    activities: list[dict] | None = None,
) -> Task:
    """Create a task, by the human (todo) or by an agent (which joins it)."""
    task = Task(
        title=title,
        description=description,
        workspace=workspace or (agent.workspace if agent else None),
        status="in_progress" if agent else "todo",
        created_by="agent" if agent else "human",
        created_by_agent_id=agent.id if agent else None,
        version=0,
        created_at=datetime.utcnow(),
        updated_at=datetime.utcnow(),
    )
    db.add(task)
    db.flush()
    log_event(db, "task_created", f"{_who(agent)} created task '{title}'", agent, task.id)
    if agent is not None:
        _join(db, agent, task)
    for item in activities or []:
        create_activity(db, task.id, item["title"], item.get("description"), agent=agent,
                        checkpoint=bool(item.get("checkpoint")), commit=False)
    db.commit()
    db.refresh(task)
    return task


def _join(db: Session, agent: Agent, task: Task) -> None:
    agent.task_id = task.id
    auto_label(db, agent, task)
    agent.last_seen_version = task.version
    agent.last_read_message_id = (
        db.query(func.max(Message.id)).filter(Message.task_id == task.id).scalar() or 0
    )
    if task.owner_agent_id is None and agent.parent_agent_id is None:
        task.owner_agent_id = agent.id
    if not task.workspace and agent.workspace:
        task.workspace = agent.workspace
    for sub in db.query(Agent).filter(Agent.parent_agent_id == agent.id, Agent.status == "active").all():
        sub.task_id = task.id
    _adopt_conversation(db, agent, task)
    # from now on the conversation is the task's; after it, the next request finds a brainstorm again
    agent.brainstorm_id = None


def _adopt_conversation(db: Session, agent: Agent, task: Task) -> None:
    """Bring into `task` the request that led the agent to it and what the agent said since.

    The prompt arrives before the agent starts or joins the task, so it sits on no task or on the
    agent's previous (closed) one; conversation already on another open task stays there.
    """
    last_prompt = (
        db.query(AgentEvent.id)
        .filter(AgentEvent.agent_id == agent.id, AgentEvent.type == "prompt")
        .order_by(AgentEvent.id.desc())
        .first()
    )
    if last_prompt is None:
        return
    open_elsewhere = db.query(Task.id).filter(Task.id != task.id, Task.status.in_(OPEN_TASK_STATUSES))
    adopted = (db.query(AgentEvent)
               .filter(AgentEvent.agent_id == agent.id, AgentEvent.id >= last_prompt[0],
                       AgentEvent.type.in_(CONVERSATION_TYPES),
                       or_(AgentEvent.task_id.is_(None), AgentEvent.task_id.not_in(open_elsewhere))))
    brainstorm_ids = {row[0] for row in adopted.with_entities(AgentEvent.brainstorm_id) if row[0]}
    adopted.update({AgentEvent.task_id: task.id, AgentEvent.brainstorm_id: None}, synchronize_session=False)
    # the request was the end of a brainstorm: link the task to it; a brainstorm left empty was just the request
    for brainstorm_id in sorted(brainstorm_ids):
        brainstorm = db.get(Brainstorm, brainstorm_id)
        has_content = (db.query(AgentEvent.id).filter(AgentEvent.brainstorm_id == brainstorm_id).first()
                       or db.query(BrainstormNote.id).filter(BrainstormNote.brainstorm_id == brainstorm_id).first())
        if has_content:
            task.brainstorm_id = task.brainstorm_id or brainstorm_id
        elif brainstorm is not None and not brainstorm.title:
            db.query(Agent).filter(Agent.brainstorm_id == brainstorm_id).update({Agent.brainstorm_id: None})
            db.delete(brainstorm)


STALE_AFTER = timedelta(minutes=10)


def _is_stale(agent: Agent, now: datetime) -> bool:
    return agent.status != "active" or now - agent.last_seen > STALE_AFTER


def join_task(db: Session, agent: Agent, task_id: int) -> Task:
    """Attach an agent (and its live subagents) to an existing task.

    Activities left in progress by agents that are no longer active (e.g. a
    previous session) are taken over by the joining agent, so a task can be
    resumed from another session.
    """
    task = get_task(db, task_id)
    if task.status == "cancelled":
        raise Conflict(f"Task {task_id} was stopped by the human: only the human can reopen it")
    if task.status == "done":
        # extending finished work: reopen it instead of starting a duplicate
        task.status = "in_progress"
        task.edited_at_version = _bump(task)
        log_event(db, "task_reopened", f"{agent.name} reopened '{task.title}'", agent, task.id,
                  payload={"previous_summary": task.summary})
    elif task.status == "todo":
        task.status = "in_progress"
        task.edited_at_version = _bump(task)
    _join(db, agent, task)
    log_event(db, "task_joined", f"{agent.name} joined '{task.title}'", agent, task.id)

    now = datetime.utcnow()
    for activity in task_activities(db, task.id):
        if activity.status not in ("in_progress", "blocked") or activity.assignee_agent_id in (None, agent.id):
            continue
        previous = db.get(Agent, activity.assignee_agent_id)
        if previous is not None and not _is_stale(previous, now):
            continue
        activity.assignee_agent_id = agent.id
        if agent.current_activity_id is None:
            agent.current_activity_id = activity.id
        log_event(db, "takeover", f"{agent.name} took over '{activity.title}'"
                  + (f" from {previous.name}" if previous else ""), agent, task.id, activity.id,
                  {"from_agent_id": previous.id if previous else None})
    db.commit()
    db.refresh(task)
    return task


def render_resume(db: Session, agent: Agent, task: Task) -> str | None:
    """Where the work on a task stands, for an agent resuming it from another session."""
    lines: list[str] = []
    if task.summary:
        lines.append(f"Summary of the work done so far: {task.summary}")
    taken = (
        db.query(Activity)
        .filter(Activity.task_id == task.id, Activity.assignee_agent_id == agent.id,
                Activity.status.in_(("in_progress", "blocked")), Activity.deleted_at_version.is_(None))
        .order_by(Activity.order_index)
        .all()
    )
    for activity in taken:
        lines.append("You take over (left in progress by a previous session):\n" + render_activity_detail(db, activity))
    done = [a for a in task_activities(db, task.id) if a.status == "done"][-3:]
    if done:
        lines.append("Last completed:\n" + "\n".join(f"- #{a.id} {a.title}: {a.result or '(no result)'}" for a in done))
    previous = (
        db.query(Agent)
        .filter(Agent.task_id == task.id, Agent.id != agent.id)
        .order_by(Agent.last_seen.desc())
        .all()
    )
    for other in previous[:2]:
        pending = [t["content"] for t in (other.todos or []) if t.get("status") in ("pending", "in_progress")]
        if pending:
            lines.append(f"{other.name}'s open to-dos: " + "; ".join(pending[:8]))
    prompts = (
        db.query(AgentEvent)
        .filter(AgentEvent.task_id == task.id, AgentEvent.type == "prompt")
        .order_by(AgentEvent.id.desc())
        .limit(3)
        .all()
    )
    if prompts:
        lines.append("Last requests from the human:\n" + "\n".join(
            f"- {str((p.payload or {}).get('prompt', p.summary))[:300]}" for p in reversed(prompts)))
    return "RESUMING THE TASK\n" + "\n\n".join(lines) if lines else None


# --------------------------------------------------------------------------- time tracking

IDLE_GAP = timedelta(minutes=5)   # longer silences between an agent's events are not work
MIN_BURST = timedelta(seconds=30)  # a lone event still counts as a little work


def _bursts(times: list[datetime]) -> list[tuple[datetime, datetime]]:
    """Group sorted timestamps into working intervals separated by gaps longer than IDLE_GAP."""
    intervals: list[tuple[datetime, datetime]] = []
    for ts in sorted(times):
        if intervals and ts - intervals[-1][1] <= IDLE_GAP:
            intervals[-1] = (intervals[-1][0], ts)
        else:
            intervals.append((ts, ts))
    return [(start, max(end, start + MIN_BURST)) for start, end in intervals]


def _union_seconds(intervals: list[tuple[datetime, datetime]]) -> float:
    total, current = 0.0, None
    for start, end in sorted(intervals):
        if current is None or start > current[1]:
            if current:
                total += (current[1] - current[0]).total_seconds()
            current = (start, end)
        else:
            current = (current[0], max(current[1], end))
    if current:
        total += (current[1] - current[0]).total_seconds()
    return total


def task_timing(db: Session, task_ids: list[int]) -> dict[int, dict]:
    """Time spent on tasks, from the agents' event timestamps and the activities' start/end.

    For each task:
      - `elapsed`: from the first activity start (or creation) to the end of the task (or now);
      - `work`: wall-clock time during which at least one agent was working (no double counting);
      - `agent`: the sum of every agent's working time (> work when subagents run in parallel);
      - `per_agent`: working seconds per agent id;
      - `per_activity`: seconds between start and end (or now) per activity id.
    """
    if not task_ids:
        return {}
    now = datetime.utcnow()
    tasks = {t.id: t for t in db.query(Task).filter(Task.id.in_(task_ids))}
    events = (
        db.query(AgentEvent.task_id, AgentEvent.agent_id, AgentEvent.ts)
        .filter(AgentEvent.task_id.in_(task_ids), AgentEvent.agent_id.isnot(None))
        .all()
    )
    times: dict[int, dict[int, list[datetime]]] = {}
    for task_id, agent_id, ts in events:
        times.setdefault(task_id, {}).setdefault(agent_id, []).append(ts)
    activities = (
        db.query(Activity)
        .filter(Activity.task_id.in_(task_ids), Activity.deleted_at_version.is_(None))
        .all()
    )
    result: dict[int, dict] = {}
    for task_id, task in tasks.items():
        per_agent_intervals = {agent_id: _bursts(ts) for agent_id, ts in times.get(task_id, {}).items()}
        own = [a for a in activities if a.task_id == task_id]
        per_activity = {
            a.id: ((a.actual_end or now) - a.actual_start).total_seconds()
            for a in own if a.actual_start is not None
        }
        starts = [a.actual_start for a in own if a.actual_start] + [i[0] for v in per_agent_intervals.values() for i in v]
        start = min(starts) if starts else task.created_at
        closed = task.status in ("done", "cancelled")
        ends = [a.actual_end for a in own if a.actual_end] + [i[1] for v in per_agent_intervals.values() for i in v]
        end = max(ends + [task.updated_at]) if closed else now
        result[task_id] = {
            "elapsed": max(0.0, (end - start).total_seconds()),
            "work": _union_seconds([i for v in per_agent_intervals.values() for i in v]),
            "agent": sum(_union_seconds(v) for v in per_agent_intervals.values()),
            "per_agent": {agent_id: _union_seconds(v) for agent_id, v in per_agent_intervals.items()},
            "per_activity": per_activity,
        }
    return result


def format_duration(seconds: float) -> str:
    minutes = int(round(seconds / 60))
    if minutes < 1:
        return "<1m"
    if minutes < 60:
        return f"{minutes}m"
    hours, minutes = divmod(minutes, 60)
    if hours < 24:
        return f"{hours}h {minutes:02d}m"
    days, hours = divmod(hours, 24)
    return f"{days}d {hours}h"


# --------------------------------------------------------------------------- digest

def digest(db: Session, days: int, workspace: str | None = None) -> dict:
    """Tasks touched in the last `days` days with their activities, results, agents and requests."""
    until = datetime.utcnow()
    since = until - timedelta(days=days)
    query = db.query(Task).filter(Task.updated_at >= since)
    if workspace:
        query = query.filter(Task.workspace == workspace)
    tasks = query.order_by(Task.updated_at.desc()).all()
    timing = task_timing(db, [t.id for t in tasks])
    items = []
    for task in tasks:
        activities = task_activities(db, task.id)
        agent_ids = {a.assignee_agent_id for a in activities if a.assignee_agent_id} | {
            row[0] for row in db.query(AgentEvent.agent_id)
            .filter(AgentEvent.task_id == task.id, AgentEvent.agent_id.isnot(None)).distinct()
        }
        agents = db.query(Agent).filter(Agent.id.in_(agent_ids)).all() if agent_ids else []
        prompts = (
            db.query(AgentEvent)
            .filter(AgentEvent.task_id == task.id, AgentEvent.type == "prompt", AgentEvent.ts >= since)
            .order_by(AgentEvent.id)
            .all()
        )
        items.append({
            "id": task.id,
            "title": task.title,
            "status": task.status,
            "workspace": task.workspace,
            "created_by": task.created_by,
            "summary": task.summary,
            "updated_at": task.updated_at.isoformat(),
            "agents": sorted({a.name for a in agents}),
            "activities": [{"title": a.title, "status": a.status, "result": a.result} for a in activities],
            "requests": [str((p.payload or {}).get("prompt", p.summary))[:500] for p in prompts],
            "work_seconds": round(timing.get(task.id, {}).get("work", 0)),
            "elapsed_seconds": round(timing.get(task.id, {}).get("elapsed", 0)),
        })
    return {"since": since.isoformat(), "until": until.isoformat(), "days": days, "workspace": workspace,
            "tasks": items}


def render_digest_markdown(data: dict) -> str:
    period = "today" if data["days"] == 1 else f"the last {data['days']} days"
    where = f" — {data['workspace']}" if data.get("workspace") else ""
    total = sum(t.get("work_seconds", 0) for t in data["tasks"])
    lines = [f"# What the agents did {period}{where}", ""]
    if total:
        lines += [f"Total working time: {format_duration(total)}", ""]
    groups = [("done", "Finished"), ("in_progress", "In progress"), ("paused", "Paused"), ("todo", "To do"),
              ("cancelled", "Stopped")]
    for status, label in groups:
        tasks = [t for t in data["tasks"] if t["status"] == status]
        if not tasks:
            continue
        lines += [f"## {label} ({len(tasks)})", ""]
        for t in tasks:
            done = sum(1 for a in t["activities"] if a["status"] == "done")
            work = format_duration(t["work_seconds"]) if t.get("work_seconds") else None
            meta = ", ".join(filter(None, [t["workspace"], " · ".join(t["agents"]), f"{done}/{len(t['activities'])}",
                                           f"{work} of work" if work else None]))
            lines.append(f"### {t['title']}" + (f" _({meta})_" if meta else ""))
            if t["summary"]:
                lines.append(t["summary"])
            for a in t["activities"]:
                mark = "x" if a["status"] == "done" else " "
                lines.append(f"- [{mark}] {a['title']}" + (f" — {a['result']}" if a["result"] else ""))
            lines.append("")
    if not data["tasks"]:
        lines.append("_Nothing happened in this period._")
    return "\n".join(lines)


# --------------------------------------------------------------------------- duplicates and merging

SIMILARITY_THRESHOLD = 0.6


def _similarity(a: str, b: str) -> float:
    a, b = a.lower().strip(), b.lower().strip()
    words_a, words_b = set(a.split()), set(b.split())
    jaccard = len(words_a & words_b) / len(words_a | words_b) if words_a | words_b else 0.0
    shorter = min(len(words_a), len(words_b))
    # "fix login" vs "fix the login page": every word of the shorter title is in the longer one
    contained = 0.9 * len(words_a & words_b) / shorter if shorter >= 2 else 0.0
    return max(SequenceMatcher(None, a, b).ratio(), jaccard, contained)


RECENTLY_DONE = timedelta(days=30)

# words that say nothing about *which* work a task is
_GENERIC_WORDS = frozenset("""
a an the and or of to in on for with from by at as per is are be it its this that these those into via
not no so than then when while all any each every some more less new old also only just
add adds added adding fix fixes fixed fixing update updates updated make makes use uses using
improve improved support supports remove removed change changes changed handle allow show shows
get set do does done work better
what how why which who whom about there here can could would should will we you me my our your let lets
il lo la gli le un una uno di da del della dei delle degli dello al alla ai alle nel nella nei nelle sul sulla
sui con su per tra fra che chi cui non ma se come cosa questo questa questi queste quello quella sono sei siamo
hai ha ho abbiamo essere fare fatto anche poi più già ancora molto tutto tutti tutta ogni dove quando perché
perche quindi allora così ok vorrei voglio fai fammi puoi riesci dimmi parliamo riprendiamo discorso
si mi ti ci vi ne pare ora adesso facciamo""".split())


def _keywords(text: str | None) -> set[str]:
    """Meaningful words of a text, lowercased, with plurals and -ing folded ("cards" -> "card",
    "activities" -> "activity", "tracking" -> "track")."""
    words = set()
    for word in "".join(c if c.isalnum() else " " for c in (text or "").lower()).split():
        if len(word) > 4 and word.endswith("ies"):
            word = word[:-3] + "y"
        elif len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
            word = word[:-1]
        if len(word) > 6 and word.endswith("ing"):
            word = word[:-3]
        if len(word) > 1 and word not in _GENERIC_WORDS:
            words.add(word)
    return words


# a word found only in a task's body (description, summary, activities) counts less than one of its title:
# long summaries mention many things the task is not about, so the body alone never makes a match
BODY_WORD_WEIGHT = 0.5


def _content_similarity(query: set[str], head: set[str], body: set[str], rarity: dict[str, float]) -> float:
    """Share of the query's keywords (weighted by rarity) found in a task's title/topics (`head`) or
    the rest of its text (`body`); needs 2+ shared words."""
    if len(query & (head | body)) < 2:
        return 0.0
    found = sum(rarity.get(w, 1.0) * (1.0 if w in head else BODY_WORD_WEIGHT) for w in query & (head | body))
    return found / sum(rarity.get(w, 1.0) for w in query)


def similar_tasks(
    db: Session,
    title: str,
    workspace: str | None,
    exclude_id: int | None = None,
    include_done: bool = False,
    description: str | None = None,
    branch: str | None = None,
) -> list[Task]:
    """Open (and optionally recently finished) tasks of the workspace that look like the same work.

    Besides the title, the new work's title and description are matched against each task's title,
    description, summary, activity titles and topic labels, so the same work is found under another
    title. Sharing the branch adds a small bonus.
    """
    candidates = board(db, workspace, OPEN_TASK_STATUSES)
    if include_done:
        since = datetime.utcnow() - RECENTLY_DONE
        candidates += [t for t in board(db, workspace, ("done",)) if t.updated_at >= since]
    candidates = [t for t in candidates if t.id != exclude_id]
    if not candidates:
        return []
    ids = [t.id for t in candidates]
    activity_titles: dict[int, list[str]] = {}
    for task_id, activity_title in (db.query(Activity.task_id, Activity.title)
                                    .filter(Activity.task_id.in_(ids), Activity.deleted_at_version.is_(None))):
        activity_titles.setdefault(task_id, []).append(activity_title)
    labels = task_labels(db, ids)
    ranked = rank_similar(title, description, [
        (t, t.title, " ".join(label.value for label in labels.get(t.id, []) if label.key == "topic"),
         " ".join([t.description or "", t.summary or "", *activity_titles.get(t.id, [])]),
         0.05 if branch and any(label.key == "branch" and label.value == branch for label in labels.get(t.id, []))
         else 0.0)
        for t in candidates
    ])
    return [task for _, task in ranked]


def rank_similar(title: str, description: str | None, candidates: list[tuple], head_coverage: bool = False) -> list:
    """Candidates that look like the same thing as `title` (+ `description`), best first.

    Each candidate is (item, its title, more head text such as topics, body text, bonus). Title and head
    words weigh fully, body words half (they never match on their own); rarer words weigh more.
    With `head_coverage` a candidate also matches when most of its own title is in the query, which
    suits a long query (a request) against short titles.
    """
    if not candidates:
        return []
    heads = [_keywords(f"{c[1]} {c[2]}") for c in candidates]
    bodies = [_keywords(c[3]) for c in candidates]
    # a word found in most candidates (e.g. "board") tells less than a rare one
    texts = [h | b for h, b in zip(heads, bodies)]
    rarity = {w: 1.0 / sum(1 for words in texts if w in words) for words in texts for w in words}
    # the description adds words to match but also dilutes the title's: keep the better of the two
    queries = [_keywords(title)]
    if description:
        queries.append(queries[0] | _keywords(description))
    scored = []
    for candidate, head, body in zip(candidates, heads, bodies):
        score = max(_similarity(title, candidate[1]),
                    *(_content_similarity(query, head, body, rarity) for query in queries))
        if head_coverage and len(head) >= 2:
            score = max(score, _content_similarity(head, queries[-1], set(), rarity))
        scored.append((score + candidate[4], candidate[0]))
    return [(score, item) for score, item in sorted(scored, key=lambda x: -x[0]) if score >= SIMILARITY_THRESHOLD]


def merge_task(db: Session, source: Task, target: Task) -> Task:
    """Move everything of `source` into `target` (activities appended) and delete `source`."""
    if source.id == target.id:
        raise PlanError("Cannot merge a task into itself")
    if target.status in ("done", "cancelled"):
        raise Conflict(f"Task {target.id} is {target.status}")
    version = _bump(target)
    offset = len(task_activities(db, target.id))
    for index, activity in enumerate(task_activities(db, source.id), start=1):
        activity.task_id = target.id
        activity.order_index = offset + index
        activity.created_at_version = activity.changed_at_version = version
    db.query(Activity).filter(Activity.task_id == source.id).update({Activity.task_id: target.id})
    db.query(AgentEvent).filter(AgentEvent.task_id == source.id).update({AgentEvent.task_id: target.id})
    db.query(Message).filter(Message.task_id == source.id).update({Message.task_id: target.id})
    db.query(Agent).filter(Agent.task_id == source.id).update({Agent.task_id: target.id})
    moved = [(label.key, label.value, label.source) for label in db.query(TaskLabel).filter(TaskLabel.task_id == source.id)]
    for source_name in {src for _, _, src in moved}:
        add_labels(db, target, [(k, v) for k, v, src in moved if src == source_name], source=source_name)
    if source.description:
        target.description = (target.description + "\n\n" if target.description else "") + source.description
    if target.status == "todo" and source.status in ("in_progress", "paused"):
        target.status = source.status
    target.edited_at_version = version
    log_event(db, "task_edit", f"human merged '{source.title}' into this task", None, target.id)
    db.flush()
    db.delete(source)
    db.commit()
    db.refresh(target)
    return target


def edit_task(db: Session, task: Task, fields: dict) -> Task:
    """Human edit of title / description / workspace."""
    allowed = {"title", "description", "workspace"}
    unknown = set(fields) - allowed
    if unknown:
        raise PlanError(f"Unknown fields: {', '.join(sorted(unknown))}")
    for key, value in fields.items():
        setattr(task, key, value)
    if fields:
        task.edited_at_version = _bump(task)
        log_event(db, "task_edit", f"human edited the task ({', '.join(sorted(fields))})", None, task.id)
    db.commit()
    db.refresh(task)
    return task


def set_task_status(db: Session, task: Task, status: str, agent: Agent | None = None,
                    summary: str | None = None) -> Task:
    """Pause, resume, stop (cancel), reopen or finish a task."""
    if status not in TASK_STATUSES:
        raise PlanError(f"Invalid status '{status}', expected one of {', '.join(TASK_STATUSES)}")
    previous = task.status
    if status == previous:
        return task
    task.status = status
    if summary is not None:
        task.summary = summary
    # nothing changed by others since the acting agent last looked (its own edits don't count)
    up_to_date = (
        agent is not None and agent.task_id == task.id
        and task.edited_at_version <= agent.last_seen_version
        and not any(changes_since(db, task.id, agent.last_seen_version, exclude_agent_id=agent.id).values())
    )
    task.edited_at_version = _bump(task)
    if up_to_date:
        # the acting agent doesn't need to be told about its own change
        agent.last_seen_version = task.version
    verbs = {"paused": "paused", "cancelled": "stopped", "done": "finished", "in_progress": "resumed", "todo": "reopened"}
    log_event(db, "task_status", f"{_who(agent)} {verbs[status]} '{task.title}'", agent, task.id,
              payload={"from": previous, "to": status, "summary": summary})
    db.commit()
    db.refresh(task)
    return task


def resume_task(db: Session, task: Task) -> Task:
    started = db.query(Agent).filter(Agent.task_id == task.id).count() or any(
        a.status != "todo" for a in task_activities(db, task.id)
    )
    return set_task_status(db, task, "in_progress" if started else "todo")


def unfinished_activities(db: Session, agent: Agent) -> list[Activity]:
    """Activities that would be left open if the agent finished its task now.

    The agent's own in-progress activities don't count (finishing completes them);
    everything else not done does: todo, blocked, pending approvals, others' work.
    """
    return [
        a for a in task_activities(db, agent.task_id)
        if a.status != "done" and not (a.status == "in_progress" and a.assignee_agent_id == agent.id
                                       and a.approval_status != "pending")
    ]


def finish_task(db: Session, agent: Agent, summary: str, force: bool = False) -> Task:
    """Mark the agent's task done; its own in-progress activities are completed with the summary.

    Refuses with `Conflict` while other activities are still open, unless `force`.
    """
    task = get_task(db, agent.task_id)
    remaining = unfinished_activities(db, agent)
    if remaining and not force:
        raise Conflict("Task not finished: activities still open: "
                       + ", ".join(f"#{a.id} {a.title} ({a.status})" for a in remaining))
    own_open = (
        db.query(Activity)
        .filter(Activity.task_id == task.id, Activity.assignee_agent_id == agent.id,
                Activity.status == "in_progress", Activity.deleted_at_version.is_(None))
        .all()
    )
    if remaining:
        log_event(db, "task_status", f"{agent.name} finished '{task.title}' leaving {len(remaining)} activities open",
                  agent, task.id, payload={"left_open": [a.id for a in remaining]})
    for activity in own_open:
        complete_activity(db, agent, activity.id, activity.result or summary)
    db.refresh(agent)
    task = set_task_status(db, task, "done", agent=agent, summary=summary)
    for member in db.query(Agent).filter(Agent.task_id == task.id).all():
        member.current_activity_id = None
    db.commit()
    return task


def delete_task(db: Session, task: Task) -> None:
    db.query(Agent).filter(Agent.task_id == task.id).update({Agent.task_id: None, Agent.current_activity_id: None})
    db.delete(task)
    db.commit()


# --------------------------------------------------------------------------- activities

def create_activity(
    db: Session,
    task_id: int,
    title: str,
    description: str | None = None,
    after_activity_id: int | None = None,
    agent: Agent | None = None,
    checkpoint: bool = False,
    commit: bool = True,
) -> Activity:
    """Insert an activity in a task, after `after_activity_id` or at the end."""
    task = get_task(db, task_id)
    items = task_activities(db, task_id)
    position = len(items)
    if after_activity_id is not None:
        ids = [a.id for a in items]
        if after_activity_id not in ids:
            raise NotFound(f"Activity {after_activity_id} not found in task {task_id}")
        position = ids.index(after_activity_id) + 1

    version = _bump(task)
    activity = Activity(task_id=task_id, title=title, description=description, status="todo",
                        checkpoint=checkpoint, created_at_version=version)
    _stamp(activity, version, agent)
    db.add(activity)
    items.insert(position, activity)
    _renumber(items)
    db.flush()
    log_event(db, "plan_edit", f"{_who(agent)} added '{title}'", agent, task_id, activity.id)
    if commit:
        db.commit()
        db.refresh(activity)
    return activity


def edit_activity(
    db: Session,
    activity: Activity,
    fields: dict,
    agent: Agent | None = None,
    commit: bool = True,
    log: bool = True,
) -> Activity:
    """Apply a partial update (title, description, status, result, assignee, checkpoint)."""
    task = get_task(db, activity.task_id)
    fields = dict(fields)
    allowed = {"title", "description", "status", "result", "assignee_agent_id", "checkpoint"}
    unknown = set(fields) - allowed
    if unknown:
        raise PlanError(f"Unknown fields: {', '.join(sorted(unknown))}")
    if not fields:
        return activity

    if "status" in fields:
        _apply_status(activity, fields.pop("status"))
    if fields.get("checkpoint") is False and activity.approval_status != "pending":
        activity.approval_status = None
    for key, value in fields.items():
        setattr(activity, key, value)

    version = _bump(task)
    _stamp(activity, version, agent)
    changed = ", ".join(sorted(fields)) or "status"
    if log:
        log_event(db, "plan_edit", f"{_who(agent)} edited '{activity.title}' ({changed})", agent, activity.task_id,
                  activity.id)
    if commit:
        db.commit()
        db.refresh(activity)
    return activity


def delete_activity(db: Session, activity: Activity, agent: Agent | None = None) -> None:
    """Remove an activity, keeping a tombstone for change tracking."""
    task = get_task(db, activity.task_id)
    version = _bump(task)
    activity.deleted_at_version = version
    _stamp(activity, version, agent)
    db.query(Agent).filter(Agent.current_activity_id == activity.id).update({Agent.current_activity_id: None})
    _renumber(task_activities(db, activity.task_id))
    log_event(db, "plan_edit", f"{_who(agent)} removed '{activity.title}'", agent, activity.task_id, activity.id)
    db.commit()


def reorder_activities(db: Session, task_id: int, ordered_ids: list[int], agent: Agent | None = None) -> list[Activity]:
    task = get_task(db, task_id)
    items = task_activities(db, task_id)
    by_id = {a.id: a for a in items}
    if sorted(ordered_ids) != sorted(by_id):
        raise PlanError("ordered_ids must contain exactly the activities of the task")
    version = _bump(task)
    for index, activity_id in enumerate(ordered_ids, start=1):
        activity = by_id[activity_id]
        if activity.order_index != index:
            activity.order_index = index
            _stamp(activity, version, agent)
    log_event(db, "plan_edit", f"{_who(agent)} reordered the activities", agent, task_id)
    db.commit()
    return task_activities(db, task_id)


def _apply_status(activity: Activity, status: str) -> None:
    if status not in ACTIVITY_STATUSES:
        raise PlanError(f"Invalid status '{status}', expected one of {', '.join(ACTIVITY_STATUSES)}")
    now = datetime.utcnow()
    if status == "in_progress" and activity.actual_start is None:
        activity.actual_start = now
    if status == "done":
        activity.actual_start = activity.actual_start or now
        activity.actual_end = now
    elif activity.actual_end is not None:
        activity.actual_end = None
    if status == "todo":
        activity.actual_start = None
        activity.assignee_agent_id = None
    activity.status = status


# --------------------------------------------------------------------------- agent work

def next_activity(db: Session, task_id: int) -> Activity | None:
    """First `todo` activity in order that nobody has claimed."""
    return (
        db.query(Activity)
        .filter(
            Activity.task_id == task_id,
            Activity.deleted_at_version.is_(None),
            Activity.status == "todo",
            Activity.assignee_agent_id.is_(None),
        )
        .order_by(Activity.order_index.asc(), Activity.id.asc())
        .first()
    )


def claim_activity(db: Session, agent: Agent, activity_id: int) -> Activity:
    """Atomically assign an activity to an agent and start it.

    Fails with `Conflict` if another agent already owns it. On a checkpoint
    the human hasn't approved yet, nothing is assigned: an approval is
    requested and the returned activity has `approval_status == "pending"`.
    """
    activity = get_activity(db, activity_id, agent.task_id)
    if activity.status == "done":
        raise Conflict(f"Activity {activity_id} is already done")
    if activity.checkpoint and activity.approval_status != "approved" and activity.assignee_agent_id != agent.id:
        return request_approval(db, agent, activity)
    claimed = db.execute(
        update(Activity)
        .where(
            Activity.id == activity_id,
            Activity.deleted_at_version.is_(None),
            or_(Activity.assignee_agent_id.is_(None), Activity.assignee_agent_id == agent.id),
        )
        .values(assignee_agent_id=agent.id)
    ).rowcount
    if not claimed:
        db.rollback()
        db.refresh(activity)
        owner = db.get(Agent, activity.assignee_agent_id) if activity.assignee_agent_id else None
        raise Conflict(f"Activity {activity_id} is already claimed by {owner.name if owner else 'another agent'}")
    db.refresh(activity)
    agent.current_activity_id = activity.id
    edit_activity(db, activity, {"status": "in_progress"}, agent=agent, commit=False, log=False)
    log_event(db, "task_status", f"{agent.name} started '{activity.title}'", agent, activity.task_id, activity.id)
    db.commit()
    db.refresh(activity)
    return activity


def complete_activity(db: Session, agent: Agent, activity_id: int, result: str) -> Activity:
    activity = get_activity(db, activity_id, agent.task_id)
    if activity.assignee_agent_id not in (None, agent.id):
        raise Conflict(f"Activity {activity_id} is owned by another agent")
    edit_activity(db, activity, {"status": "done", "result": result, "assignee_agent_id": agent.id},
                  agent=agent, commit=False, log=False)
    if agent.current_activity_id == activity.id:
        agent.current_activity_id = None
    log_event(db, "task_status", f"{agent.name} completed '{activity.title}'", agent, activity.task_id, activity.id,
              {"result": result})
    db.commit()
    db.refresh(activity)
    return activity


# --------------------------------------------------------------------------- checkpoints and holds

def request_approval(db: Session, agent: Agent, activity: Activity) -> Activity:
    """Put a checkpoint activity on hold until the human approves it."""
    if activity.approval_status == "pending" and activity.approval_requested_by_agent_id not in (None, agent.id):
        owner = db.get(Agent, activity.approval_requested_by_agent_id)
        raise Conflict(f"Activity {activity.id} is waiting for approval requested by "
                       f"{owner.name if owner else 'another agent'}")
    if activity.approval_status != "pending":
        activity.approval_status = "pending"
        activity.approval_requested_by_agent_id = agent.id
        activity.approval_requested_at = datetime.utcnow()
        activity.approval_note = None
        version = _bump(get_task(db, activity.task_id))
        _stamp(activity, version, agent)
        log_event(db, "approval_request", f"{agent.name} is waiting for approval to start '{activity.title}'",
                  agent, activity.task_id, activity.id)
    agent.current_activity_id = activity.id
    db.commit()
    db.refresh(activity)
    return activity


def _pending(db: Session, activity: Activity) -> Agent | None:
    if activity.approval_status != "pending":
        raise PlanError(f"Activity {activity.id} is not waiting for approval")
    return db.get(Agent, activity.approval_requested_by_agent_id) if activity.approval_requested_by_agent_id else None


def approve_activity(db: Session, activity: Activity) -> Activity:
    """Approve a checkpoint: the waiting agent gets the activity and starts it."""
    agent = _pending(db, activity)
    activity.approval_status = "approved"
    activity.approval_note = None
    if agent is not None and activity.assignee_agent_id is None:
        activity.assignee_agent_id = agent.id
        agent.current_activity_id = activity.id
        _apply_status(activity, "in_progress")
    version = _bump(get_task(db, activity.task_id))
    _stamp(activity, version, None)
    log_event(db, "approval", f"human approved '{activity.title}'", None, activity.task_id, activity.id)
    db.commit()
    db.refresh(activity)
    return activity


def reject_activity(db: Session, activity: Activity, note: str | None = None) -> Activity:
    """Reject a checkpoint: the activity stays todo and the agent gets the note."""
    agent = _pending(db, activity)
    activity.approval_status = "rejected"
    activity.approval_note = note
    if agent is not None and agent.current_activity_id == activity.id:
        agent.current_activity_id = None
    version = _bump(get_task(db, activity.task_id))
    _stamp(activity, version, None)
    log_event(db, "approval", f"human rejected '{activity.title}'" + (f": {note}" if note else ""),
              None, activity.task_id, activity.id)
    db.commit()
    db.refresh(activity)
    return activity


def approval_outcome(db: Session, agent: Agent, activity_id: int) -> tuple[str, Activity | None]:
    """What happened to the approval an agent is waiting for.

    One of "pending", "approved", "rejected", "lifted" (checkpoint removed),
    "removed" (activity deleted) or "not_requested".
    """
    db.expire_all()
    activity = db.get(Activity, activity_id)
    if activity is None or activity.deleted_at_version is not None:
        return "removed", None
    if activity.approval_requested_by_agent_id != agent.id:
        return "not_requested", activity
    if not activity.checkpoint and activity.approval_status == "pending":
        activity.approval_status = None
        db.commit()
        return "lifted", activity
    return activity.approval_status or "not_requested", activity


def waiting_approval(db: Session, agent: Agent) -> Activity | None:
    """The checkpoint activity this agent is currently held at, if any."""
    return (
        db.query(Activity)
        .filter(
            Activity.approval_requested_by_agent_id == agent.id,
            Activity.approval_status == "pending",
            Activity.checkpoint.is_(True),
            Activity.deleted_at_version.is_(None),
        )
        .first()
    )


def hold_reason(db: Session, agent: Agent) -> tuple[str, str] | None:
    """Why the human is holding this agent: ("cancelled" | "paused" | "approval", message)."""
    task = db.get(Task, agent.task_id) if agent.task_id else None
    if task is not None and task.status == "cancelled":
        return "cancelled", (
            f"[LINEO] The human STOPPED the task '{task.title}'. Stop working on it now: don't use any more tools, "
            "reply with a short summary of what you did and where you left off, then end your turn."
        )
    if task is not None and task.status == "paused":
        return "paused", (
            f"[LINEO] The human PAUSED the task '{task.title}'. Don't do anything else: call the Lineo tool "
            "wait_for_human and keep calling it until it says you can continue."
        )
    held = waiting_approval(db, agent)
    if held is not None:
        return "approval", (
            f"[LINEO] You are held at CHECKPOINT activity #{held.id} '{held.title}': the human must approve it "
            f"before you start. Don't do anything else: call wait_for_human(activity_id={held.id}) and keep "
            "calling it until it answers approved or rejected."
        )
    return None


# --------------------------------------------------------------------------- agent to-do lists and transcripts

TODO_STATUSES = {"pending", "in_progress", "completed", "cancelled"}


def set_todos(db: Session, agent: Agent, todos: list) -> list[dict]:
    """Store the latest snapshot of an agent's own to-do list."""
    clean = []
    for item in todos or []:
        if not isinstance(item, dict):
            continue
        content = str(item.get("content") or item.get("subject") or item.get("title") or "").strip()
        if not content:
            continue
        status = str(item.get("status") or "pending")
        clean.append({
            "content": content[:500],
            "status": status if status in TODO_STATUSES else "pending",
            "active_form": str(item.get("activeForm") or item.get("active_form") or "")[:500] or None,
        })
    if clean == (agent.todos or []):
        return clean
    agent.todos = clean
    agent.todos_updated_at = datetime.utcnow()
    done = sum(1 for t in clean if t["status"] == "completed")
    current = next((t for t in clean if t["status"] == "in_progress"), None)
    summary = f"{agent.name} to-do list: {done}/{len(clean)} done"
    if current:
        summary += f" · now: {current['active_form'] or current['content']}"
    log_event(db, "todos", summary, agent, activity_id=agent.current_activity_id, payload={"todos": clean})
    db.commit()
    return clean


TRANSCRIPT_KINDS = {"thinking": "thinking", "text": "said"}
MAX_TRANSCRIPT_TEXT = 8000
# the agent's side of the session conversation, with the human's requests
CONVERSATION_TYPES = ("prompt", "said", "thinking")


def _entry_time(raw) -> datetime | None:
    """The transcript timestamp of an entry (UTC, naive), never in the future."""
    if not isinstance(raw, str) or not raw:
        return None
    try:
        value = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None
    if value.tzinfo:
        value = value.astimezone(timezone.utc).replace(tzinfo=None)
    return min(value, datetime.utcnow())


def _activity_at(db: Session, agent: Agent, ts: datetime) -> int | None:
    """The activity of the agent's task that the agent had in progress at `ts`."""
    if agent.task_id is None:
        return None
    row = (
        db.query(Activity.id)
        .filter(Activity.task_id == agent.task_id, Activity.assignee_agent_id == agent.id,
                Activity.deleted_at_version.is_(None), Activity.actual_start <= ts,
                or_(Activity.actual_end.is_(None), Activity.actual_end >= ts))
        .order_by(Activity.actual_start.desc())
        .first()
    )
    return row[0] if row else None


def add_transcript(db: Session, agent: Agent, entries: list, brainstorm_id: int | None = None) -> int:
    """Store what the agent wrote and reasoned (from its transcript) as events.

    Entries come in batches at the next hook call (a subagent's only when it stops): with the
    transcript `ts` the event keeps the time it was written and the activity in progress then.
    `uuid` points back to the message in the client's transcript. With `brainstorm_id` (the agent is
    not on an open task) the entries go to that brainstorm instead.
    """
    added = 0
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        kind = TRANSCRIPT_KINDS.get(str(entry.get("kind")))
        text = str(entry.get("text") or "").strip()
        if not kind or not text:
            continue
        ts = _entry_time(entry.get("ts"))
        activity_id = None if brainstorm_id else (_activity_at(db, agent, ts) if ts else None) or agent.current_activity_id
        payload = {"text": text[:MAX_TRANSCRIPT_TEXT], "truncated": len(text) > MAX_TRANSCRIPT_TEXT}
        if entry.get("uuid"):
            payload["uuid"] = str(entry["uuid"])[:64]
        first_line = text.splitlines()[0][:160]
        log_event(db, kind, f"{agent.name} · {first_line}", agent, activity_id=activity_id, payload=payload, ts=ts,
                  brainstorm_id=brainstorm_id)
        added += 1
    if added:
        db.commit()
    return added


# --------------------------------------------------------------------------- agents

def upsert_agent(
    db: Session,
    key: str,
    name: str | None = None,
    kind: str | None = None,
    parent_key: str | None = None,
    workspace: str | None = None,
    branch: str | None = None,
    model: str | None = None,
) -> Agent:
    """Create the agent identified by `key`, or refresh it.

    A subagent joins its master's task and inherits its workspace and branch.
    A new branch or model is added as a label to the agent's task.
    """
    agent = db.query(Agent).filter(Agent.key == key).first()
    parent = db.query(Agent).filter(Agent.key == parent_key).first() if parent_key else None
    created = agent is None
    if agent is None:
        agent = Agent(key=key, name=name or "agent", kind=kind or "claude", status="active", todos=[])
        db.add(agent)
    if name:
        agent.name = name
    if kind:
        agent.kind = kind
    if workspace:
        agent.workspace = workspace
    changed = False
    if branch and branch != agent.branch:
        agent.branch, changed = branch[:255], True
    if model and model != agent.model:
        agent.model, changed = model[:128], True
    if parent is not None:
        agent.parent_agent_id = parent.id
        agent.workspace = agent.workspace or parent.workspace
        if not agent.branch and parent.branch:
            agent.branch, changed = parent.branch, True
        if parent.task_id and (created or agent.task_id is None):
            task = db.get(Task, parent.task_id)
            if task is not None:
                db.flush()
                _join(db, agent, task)
    if changed and agent.task_id:
        auto_label(db, agent)
    agent.status = "active"
    agent.last_seen = datetime.utcnow()
    db.commit()
    db.refresh(agent)
    return agent


def require_agent(db: Session, key: str) -> Agent:
    agent = db.query(Agent).filter(Agent.key == key).first()
    if agent is None:
        raise NotFound(f"Unknown agent '{key}': call register_agent first")
    agent.last_seen = datetime.utcnow()
    return agent


def require_task_agent(db: Session, key: str) -> Agent:
    agent = require_agent(db, key)
    if agent.task_id is None:
        raise PlanError("You are not on a task yet: call start_task (new work) or join_task (a task from the board)")
    return agent


def set_agent_status(db: Session, agent: Agent, status: str) -> None:
    agent.status = status
    agent.last_seen = datetime.utcnow()
    db.commit()


# --------------------------------------------------------------------------- messages

def send_message(
    db: Session,
    task_id: int,
    body: str,
    sender: Agent | None = None,
    to_agent_id: int | None = None,
    activity_id: int | None = None,
) -> Message:
    get_task(db, task_id)
    if to_agent_id is not None:
        target = db.get(Agent, to_agent_id)
        if target is None or target.task_id != task_id:
            raise NotFound(f"Agent {to_agent_id} not found on task {task_id}")
    message = Message(
        task_id=task_id,
        from_agent_id=sender.id if sender else None,
        to_agent_id=to_agent_id,
        activity_id=activity_id,
        sender="agent" if sender else "human",
        body=body,
        created_at=datetime.utcnow(),
    )
    db.add(message)
    db.flush()
    to = db.get(Agent, to_agent_id).name if to_agent_id else "everyone"
    log_event(db, "message", f"{_who(sender)} → {to}: {body[:120]}", sender, task_id, activity_id,
              {"message_id": message.id})
    db.commit()
    db.refresh(message)
    return message


def unread_messages(db: Session, agent: Agent, mark_read: bool = True) -> list[Message]:
    if agent.task_id is None:
        return []
    messages = (
        db.query(Message)
        .filter(
            Message.task_id == agent.task_id,
            Message.id > agent.last_read_message_id,
            or_(Message.to_agent_id.is_(None), Message.to_agent_id == agent.id),
            or_(Message.from_agent_id.is_(None), Message.from_agent_id != agent.id),
        )
        .order_by(Message.id.asc())
        .all()
    )
    if mark_read and messages:
        agent.last_read_message_id = messages[-1].id
        db.commit()
    return messages


# --------------------------------------------------------------------------- change tracking

def changes_since(db: Session, task_id: int, since_version: int, exclude_agent_id: int | None = None) -> dict:
    """Classify activities touched after `since_version` as added/modified/removed.

    Changes whose last author is `exclude_agent_id` are skipped: an agent
    does not need to be told about its own edits.
    """
    touched = (
        db.query(Activity)
        .filter(Activity.task_id == task_id, Activity.changed_at_version > since_version)
        .order_by(Activity.order_index.asc(), Activity.id.asc())
        .all()
    )
    result: dict[str, list[Activity]] = {"added": [], "modified": [], "removed": []}
    for activity in touched:
        if exclude_agent_id is not None and activity.changed_by_agent_id == exclude_agent_id:
            continue
        if activity.deleted_at_version is not None:
            if activity.created_at_version <= since_version:
                result["removed"].append(activity)
        elif activity.created_at_version > since_version:
            result["added"].append(activity)
        else:
            result["modified"].append(activity)
    return result


FULL_TASK_THRESHOLD = 6


def pending_notice(db: Session, agent: Agent) -> str | None:
    """Build the "task changed / new messages" notice for an agent.

    Marks the version and messages as seen. Returns None when there is
    nothing new for this agent.
    """
    if agent.task_id is None:
        return None
    task = get_task(db, agent.task_id)
    parts: list[str] = []
    if task.version > agent.last_seen_version:
        changes = changes_since(db, task.id, agent.last_seen_version, exclude_agent_id=agent.id)
        task_edited = task.edited_at_version > agent.last_seen_version
        changed = sum(len(v) for v in changes.values())
        if task_edited:
            header = f"THE TASK ITSELF WAS UPDATED: #{task.id} '{task.title}' — {task.status}"
            parts.append(header + (f"\n{task.description}" if task.description else ""))
        if changed:
            parts.append(render_changes(changes, with_details=True))
        if changed > FULL_TASK_THRESHOLD:
            parts.append(render_task(db, task))
        elif changed or task_edited:
            parts.append("(call get_task for the full list of activities)")
        agent.last_seen_version = task.version
    messages = unread_messages(db, agent, mark_read=True)
    if messages:
        parts.append(render_messages(db, messages))
    db.commit()
    if not parts:
        return None
    return "\n\n".join(["[LINEO] Your task or your inbox changed while you were working."] + parts)


# --------------------------------------------------------------------------- rendering for agents

STATUS_ICON = {"todo": "[ ]", "in_progress": "[~]", "blocked": "[!]", "done": "[x]"}


def render_task(db: Session, task: Task) -> str:
    names = {a.id: a.name for a in db.query(Agent).filter(Agent.task_id == task.id).all()}
    names.update({a.id: a.name for a in db.query(Agent).filter(
        Agent.id.in_({x.assignee_agent_id for x in task_activities(db, task.id) if x.assignee_agent_id})).all()})
    labels = task_labels(db, [task.id]).get(task.id, [])
    lines = [f"TASK #{task.id} '{task.title}' — {task.status} (version {task.version}"
             + (f", workspace {task.workspace}" if task.workspace else "")
             + (", " + " ".join(f"{label.key}:{label.value}" for label in labels) if labels else "") + ")"]
    if task.description:
        lines.append(task.description)
    for index, activity in enumerate(task_activities(db, task.id), start=1):
        owner = f" — {names.get(activity.assignee_agent_id, '?')}" if activity.assignee_agent_id else ""
        flag = ""
        if activity.checkpoint and activity.status != "done":
            flag = " ⚑ CHECKPOINT (human approval required before starting)"
            if activity.approval_status == "pending":
                flag = " ⚑ CHECKPOINT — waiting for human approval"
            elif activity.approval_status == "approved":
                flag = " ⚑ CHECKPOINT — approved"
        lines.append(f"{index}. {STATUS_ICON.get(activity.status, '[?]')} #{activity.id} {activity.title}{owner}{flag}")
        if activity.description and activity.status != "done":
            lines.append(f"   {activity.description}")
    if len(lines) <= 2:
        lines.append("(no activities yet: add them with add_activities)")
    return "\n".join(lines)


def render_board(
    db: Session,
    workspace: str | None = None,
    branch: str | None = None,
    statuses: tuple[str, ...] = OPEN_TASK_STATUSES,
    session: str | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
    limit: int = 30,
) -> str:
    labels = [(key, value) for key, value in (("branch", branch), ("session", session)) if value]
    tasks = board(db, workspace, statuses, labels or None, since, until)
    task_labels_by_id = task_labels(db, [t.id for t in tasks[:limit]])
    branches = {task_id: [label.value for label in labels if label.key == "branch"]
                for task_id, labels in task_labels_by_id.items()}
    only_open = set(statuses) <= set(OPEN_TASK_STATUSES)
    if only_open:
        what = "open tasks"
    elif set(statuses) == set(TASK_STATUSES):
        what = "tasks"
    else:
        what = f"tasks ({', '.join(statuses)})"
    filters = [f"in workspace '{workspace}'"] if workspace else []
    filters += [f"{key} {value}" for key, value in labels]
    if since:
        filters.append(f"updated since {since:%Y-%m-%d %H:%M}")
    if until:
        filters.append(f"updated before {until:%Y-%m-%d %H:%M}")
    where = (" " + ", ".join(filters)) if filters else ""
    if not tasks:
        return f"BOARD: no {what}{where}."
    lines = [f"BOARD — {what}{where}:"]
    for task in tasks[:limit]:
        activities = task_activities(db, task.id)
        done = sum(1 for a in activities if a.status == "done")
        author = "human" if task.created_by == "human" else "agent"
        line = (f"- #{task.id} {task.title} — {task.status}, {done}/{len(activities)} activities, by {author}"
                + (f" [{task.workspace}]" if task.workspace and not workspace else "")
                + (f" (branch {', '.join(branches[task.id])})" if branches.get(task.id) else ""))
        if not only_open:
            line += f", updated {task.updated_at:%Y-%m-%d %H:%M}"
            if task.summary:
                line += f"\n  {task.summary if len(task.summary) <= 200 else task.summary[:197] + '...'}"
        lines.append(line)
    if len(tasks) > limit:
        lines.append(f"... and {len(tasks) - limit} more: narrow with since/until, branch or session.")
    return "\n".join(lines)


def conversation(
    db: Session, task_id: int, activity_id: int | None = None, thinking: bool = False
) -> list[AgentEvent]:
    """The session conversation behind a task (or one activity): requests and replies, in time order."""
    types = CONVERSATION_TYPES if thinking else tuple(t for t in CONVERSATION_TYPES if t != "thinking")
    query = db.query(AgentEvent).filter(AgentEvent.task_id == task_id, AgentEvent.type.in_(types))
    if activity_id is not None:
        query = query.filter(AgentEvent.activity_id == activity_id)
    return query.order_by(AgentEvent.ts.asc(), AgentEvent.id.asc()).all()


def conversation_text(event: AgentEvent) -> str:
    payload = event.payload or {}
    return str(payload.get("prompt") or payload.get("text") or event.summary)


MAX_CONVERSATION_CHARS = 24000
MAX_CONVERSATION_MESSAGE = 3000


def conversation_lines(db: Session, events: list[AgentEvent], heading=None, more_hint: str = "") -> list[str]:
    """`[time] who: text` lines; `heading(event)` returns a section title where it changes."""
    names = {a.id: a.name for a in db.query(Agent).filter(Agent.id.in_({e.agent_id for e in events if e.agent_id}))}
    lines, used, current = [], 0, object()
    for index, event in enumerate(events):
        if heading is not None and heading(event) != current:
            current = heading(event)
            lines.append(f"\n── {current} ──")
        text = conversation_text(event).strip()
        if len(text) > MAX_CONVERSATION_MESSAGE:
            text = text[:MAX_CONVERSATION_MESSAGE] + " […]"
        if used + len(text) > MAX_CONVERSATION_CHARS:
            lines.append(f"\n… {len(events) - index} more messages{more_hint}.")
            break
        used += len(text)
        who = "human" if event.type == "prompt" else names.get(event.agent_id, "agent")
        if event.type == "thinking":
            who += " (thinking)"
        lines.append(f"[{event.ts:%Y-%m-%d %H:%M}] {who}: {text}")
    return lines


def render_conversation(db: Session, task: Task, events: list[AgentEvent], activity: Activity | None = None) -> str:
    """Conversation as text: who said what and when, with a heading where the activity changes."""
    scope = f"activity #{activity.id} {activity.title}" if activity else f"task #{task.id} {task.title}"
    if not events:
        return f"No conversation recorded for {scope}."
    titles = dict(db.query(Activity.id, Activity.title).filter(Activity.task_id == task.id).all())

    def heading(event: AgentEvent) -> str:
        current = event.activity_id
        return f"#{current} {titles.get(current, '')}".rstrip() if current else "outside activities"

    return "\n".join([f"CONVERSATION — {scope}:",
                      *conversation_lines(db, events, None if activity else heading,
                                          ": pass activity_id to read one activity")])


def activity_notes(db: Session, activity_id: int, limit: int = 10) -> list[AgentEvent]:
    notes = (
        db.query(AgentEvent)
        .filter(AgentEvent.activity_id == activity_id, AgentEvent.type == "note")
        .order_by(AgentEvent.id.desc())
        .limit(limit)
        .all()
    )
    return list(reversed(notes))


def render_activity_detail(db: Session, activity: Activity) -> str:
    """An activity with its instructions, the agents' notes and the result so far."""
    lines = [f"#{activity.id} {activity.title} — {activity.status}"]
    if activity.description:
        lines.append(f"Instructions: {activity.description}")
    notes = activity_notes(db, activity.id)
    if notes:
        names = {a.id: a.name for a in db.query(Agent).filter(Agent.id.in_({n.agent_id for n in notes if n.agent_id})).all()}
        lines.append("Notes:")
        for note in notes:
            text = (note.payload or {}).get("note") or note.summary
            lines.append(f"- [{note.ts:%H:%M}] {names.get(note.agent_id, 'human')}: {text}")
    if activity.result:
        lines.append(f"Result: {activity.result}")
    return "\n".join(lines)


def render_handover(db: Session, activity: Activity, limit: int = 3) -> str | None:
    """Results of the activities completed right before `activity`."""
    previous = [a for a in task_activities(db, activity.task_id)
                if a.order_index < activity.order_index and a.status == "done"][-limit:]
    if not previous:
        return None
    return "\n".join(["Previous activities:"]
                     + [f"- #{a.id} {a.title}: {a.result or '(no result reported)'}" for a in previous])


def render_agent_status(db: Session, agent: Agent) -> str:
    """Where the agent is: its task, current activity with notes, holds, its to-do list."""
    lines = [f"YOUR STATUS (agent_key '{agent.key}', {agent.name})"]
    task = db.get(Task, agent.task_id) if agent.task_id else None
    if task is None:
        lines.append("You are not on a task: use start_task (new work) or join_task (a task from the board).")
    else:
        lines.append(f"Task #{task.id} '{task.title}' — {task.status}")
        hold = hold_reason(db, agent)
        if hold is not None:
            lines.append(hold[1])
        owned = (
            db.query(Activity)
            .filter(Activity.assignee_agent_id == agent.id, Activity.status.in_(("in_progress", "blocked")),
                    Activity.deleted_at_version.is_(None))
            .order_by(Activity.order_index)
            .all()
        )
        for activity in owned:
            lines.append("Working on:\n" + render_activity_detail(db, activity))
        if not owned and hold is None:
            lines.append("You are not working on any activity: use next_activity.")
        done = (
            db.query(Activity)
            .filter(Activity.assignee_agent_id == agent.id, Activity.status == "done",
                    Activity.deleted_at_version.is_(None))
            .order_by(Activity.order_index)
            .all()
        )
        if done:
            lines.append("You completed: " + ", ".join(f"#{a.id} {a.title}" for a in done))
    if agent.todos:
        icons = {"completed": "[x]", "in_progress": "[~]", "pending": "[ ]", "cancelled": "[-]"}
        lines.append("Your to-do list:")
        lines.extend(f"{icons.get(t['status'], '[ ]')} {t['content']}" for t in agent.todos)
    return "\n".join(lines)


def render_changes(changes: dict, with_details: bool = False) -> str:
    """List added / modified / removed activities; `with_details` adds position, flags and instructions."""
    lines = ["ACTIVITY CHANGES:"]

    def detail(activity: Activity) -> str:
        if not with_details:
            return ""
        extra = f"\n    position {activity.order_index}"
        if activity.checkpoint and activity.status != "done":
            extra += ", ⚑ CHECKPOINT (human approval required before starting)"
        if activity.description:
            extra += f"\n    {activity.description}"
        return extra

    for activity in changes["added"]:
        lines.append(f"+ added #{activity.id} {activity.title}" + _by(activity) + detail(activity))
    for activity in changes["modified"]:
        lines.append(f"~ modified #{activity.id} {activity.title} (status {activity.status})" + _by(activity)
                     + detail(activity))
    for activity in changes["removed"]:
        lines.append(f"- removed #{activity.id} {activity.title}" + _by(activity))
    return "\n".join(lines)


def _by(activity: Activity) -> str:
    return " by the human" if activity.changed_by == "human" else ""


def render_messages(db: Session, messages: list[Message]) -> str:
    names = {a.id: a.name for a in db.query(Agent).filter(
        Agent.id.in_({m.from_agent_id for m in messages if m.from_agent_id})).all()}
    lines = ["NEW MESSAGES:"]
    for m in messages:
        sender = "HUMAN" if m.from_agent_id is None else names.get(m.from_agent_id, "agent")
        target = "" if m.to_agent_id is None else " (to you)"
        about = f" [activity #{m.activity_id}]" if m.activity_id else ""
        lines.append(f"- {sender}{target}{about}: {m.body}")
    return "\n".join(lines)
