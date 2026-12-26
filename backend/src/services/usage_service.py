"""Token usage: what each task and activity cost in tokens, and how much of it was Lineo.

Agents' replies come with their usage (Claude Code transcript, opencode messages): one row per reply
(the same reply shows up several times), filed like the conversation under the task and the activity
in progress when it was written. Lineo also measures what it exchanges with agents — the context it
injects (session start, notices), its tool results, and the arguments agents write to its tools —
as estimated tokens: that is Lineo's share.
"""

from __future__ import annotations

import json
import math
from datetime import datetime

from sqlalchemy import func
from sqlalchemy.orm import Session

from src.db.models import Agent, LineoTraffic, Task, TokenUsage
from src.services import brainstorm_service, plan_service

FIELDS = ("input", "output", "cache_read", "cache_write", "reasoning")
# tokens are estimated from text at about four characters each
CHARS_PER_TOKEN = 4


def estimate(text: str) -> int:
    return math.ceil(len(text) / CHARS_PER_TOKEN) if text else 0


def _count(value) -> int:
    try:
        return max(0, int(value or 0))
    except (TypeError, ValueError):
        return 0


def add_usage(db: Session, agent: Agent, entries: list, brainstorm_id: int | None = None) -> int:
    """Store the usage of replies (by message id: a repeat replaces, never adds)."""
    # a reply shows up on several records, often in the same batch: keep the last one per message id
    latest = {str(e["id"])[:128]: e for e in entries or [] if isinstance(e, dict) and e.get("id")}
    stored = 0
    for message_id, entry in latest.items():
        ts = plan_service._entry_time(entry.get("ts")) or datetime.utcnow()
        row = db.query(TokenUsage).filter(TokenUsage.message_id == message_id).first()
        if row is None:
            activity_id = None if brainstorm_id else (plan_service._activity_at(db, agent, ts) or agent.current_activity_id)
            row = TokenUsage(message_id=message_id, agent_id=agent.id, task_id=None if brainstorm_id else agent.task_id,
                             activity_id=activity_id, brainstorm_id=brainstorm_id, ts=ts)
            if not plan_service.insert_once(db, row):  # a parallel hook brought the same reply
                row = db.query(TokenUsage).filter(TokenUsage.message_id == message_id).one()
        row.model = str(entry.get("model") or "")[:128] or row.model
        for field in FIELDS:
            setattr(row, field, _count(entry.get(field)))
        stored += 1
    if stored:
        db.commit()
    return stored


def track(db: Session, agent: Agent | None, direction: str, kind: str, text: str, tool: str | None = None) -> None:
    """Record text Lineo put into an agent's context ("in") or an agent wrote to Lineo ("out")."""
    if agent is None or not text:
        return
    brainstorm = None if agent.task_id else brainstorm_service.current(db, agent)
    db.add(LineoTraffic(agent_id=agent.id, task_id=agent.task_id, activity_id=agent.current_activity_id,
                        brainstorm_id=brainstorm.id if brainstorm else None,
                        direction=direction, kind=kind, tool=tool, chars=len(text), tokens=estimate(text),
                        ts=datetime.utcnow()))
    db.commit()


def track_tool(db: Session, agent: Agent | None, tool: str, arguments: dict, result: str) -> None:
    """A Lineo tool call: its arguments (written by the agent) and its result (read by the agent)."""
    if agent is None:
        return
    args = {k: v for k, v in arguments.items() if k != "agent_key" and v is not None}
    track(db, agent, "out", "tool", json.dumps(args, ensure_ascii=False, default=str) if args else "", tool)
    track(db, agent, "in", "tool", result or "", tool)


def hook_text(output: dict) -> str:
    """The text a hook answer puts into the agent's context (or hands back when holding it)."""
    if not isinstance(output, dict):
        return ""
    specific = output.get("hookSpecificOutput") or {}
    parts = [specific.get("additionalContext"), specific.get("permissionDecisionReason"),
             output.get("context"), output.get("reason")]
    return "\n".join(p for p in parts if isinstance(p, str) and p)


# --------------------------------------------------------------------------- reading

def _empty() -> dict:
    return {**{f: 0 for f in FIELDS}, "lineo_in": 0, "lineo_out": 0}


def _totals(db: Session, column: str, ids: list[int]) -> dict[int, dict]:
    """Token sums and Lineo's share, grouped by `column` (task_id or brainstorm_id)."""
    out: dict[int, dict] = {}
    if not ids:
        return out
    usage_key, traffic_key = getattr(TokenUsage, column), getattr(LineoTraffic, column)
    rows = (db.query(usage_key, *(func.sum(getattr(TokenUsage, f)) for f in FIELDS))
            .filter(usage_key.in_(ids)).group_by(usage_key).all())
    for key, *sums in rows:
        out.setdefault(key, _empty()).update({f: int(v or 0) for f, v in zip(FIELDS, sums)})
    lineo = (db.query(traffic_key, LineoTraffic.direction, func.sum(LineoTraffic.tokens))
             .filter(traffic_key.in_(ids)).group_by(traffic_key, LineoTraffic.direction).all())
    for key, direction, tokens in lineo:
        out.setdefault(key, _empty())[f"lineo_{direction}"] = int(tokens or 0)
    return out


def totals(db: Session, task_ids: list[int]) -> dict[int, dict]:
    """Per task: token sums and Lineo's share."""
    return _totals(db, "task_id", task_ids)


def brainstorm_totals(db: Session, brainstorm_ids: list[int]) -> dict[int, dict]:
    """Per brainstorm: the tokens of the conversation outside tasks, and Lineo's share."""
    return _totals(db, "brainstorm_id", brainstorm_ids)


def thread_totals(db: Session, thread_ids: list[int]) -> dict[int, dict]:
    """Per thread: the sum of its tasks' tokens."""
    if not thread_ids:
        return {}
    task_threads = dict(db.query(Task.id, Task.thread_id).filter(Task.thread_id.in_(thread_ids)).all())
    out: dict[int, dict] = {}
    for task_id, sums in totals(db, list(task_threads)).items():
        total = out.setdefault(task_threads[task_id], _empty())
        for field, value in sums.items():
            total[field] += value
    return out


def breakdown(db: Session, task_id: int) -> dict:
    """A task's tokens: total, per activity, per agent, per model, and Lineo's share by kind and tool."""
    def sums(group_column):
        rows = (db.query(group_column, *(func.sum(getattr(TokenUsage, f)) for f in FIELDS))
                .filter(TokenUsage.task_id == task_id).group_by(group_column).all())
        return {key: {f: int(v or 0) for f, v in zip(FIELDS, values)} for key, *values in rows}

    total = totals(db, [task_id]).get(task_id, _empty())
    per_activity = sums(TokenUsage.activity_id)
    lineo_activity = (db.query(LineoTraffic.activity_id, LineoTraffic.direction, func.sum(LineoTraffic.tokens))
                      .filter(LineoTraffic.task_id == task_id)
                      .group_by(LineoTraffic.activity_id, LineoTraffic.direction).all())
    for activity_id, direction, tokens in lineo_activity:
        per_activity.setdefault(activity_id, {f: 0 for f in FIELDS})[f"lineo_{direction}"] = int(tokens or 0)
    names = dict(db.query(Agent.id, Agent.name).filter(Agent.id.in_(
        [a for a in sums(TokenUsage.agent_id) if a is not None])).all())
    lineo_kinds = (db.query(LineoTraffic.kind, LineoTraffic.tool, LineoTraffic.direction, func.sum(LineoTraffic.tokens))
                   .filter(LineoTraffic.task_id == task_id)
                   .group_by(LineoTraffic.kind, LineoTraffic.tool, LineoTraffic.direction).all())
    lineo: dict[str, dict] = {}
    for kind, tool, direction, tokens in lineo_kinds:
        lineo.setdefault(tool or kind, {"in": 0, "out": 0})[direction] = int(tokens or 0)
    return {
        "total": total,
        "outside_activities": per_activity.pop(None, None),
        "per_activity": {str(k): v for k, v in per_activity.items()},
        "per_agent": [{"agent_id": k, "name": names.get(k, "agent"), **v} for k, v in sums(TokenUsage.agent_id).items()],
        "per_model": [{"model": k or "unknown", **v} for k, v in sums(TokenUsage.model).items()],
        "lineo": dict(sorted(lineo.items(), key=lambda x: -(x[1]["in"] + x[1]["out"]))),
    }
