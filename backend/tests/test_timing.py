"""Time spent on tasks, per agent and per activity."""

from datetime import datetime, timedelta

from src.db.models import AgentEvent
from src.services import plan_service as ps


def at(base, minutes):
    return base + timedelta(minutes=minutes)


def test_work_time_counts_bursts_and_parallel_agents_once(db):
    task = ps.create_task(db, "t", workspace="repo")
    master = ps.upsert_agent(db, "m", "master", workspace="repo")
    ps.join_task(db, master, task.id)
    sub = ps.upsert_agent(db, "m:s", "sub", parent_key="m")
    db.query(AgentEvent).delete()
    base = datetime.utcnow() - timedelta(hours=3)
    # master: 10 minutes of work, a 1 hour break, 5 more minutes
    for minute in [0, 2, 4, 6, 8, 10, 70, 72, 75]:
        db.add(AgentEvent(task_id=task.id, agent_id=master.id, type="tool_call", summary="", payload={}, ts=at(base, minute)))
    # subagent works in parallel with the master's first burst
    for minute in [1, 3, 5, 7]:
        db.add(AgentEvent(task_id=task.id, agent_id=sub.id, type="tool_call", summary="", payload={}, ts=at(base, minute)))
    db.commit()

    t = ps.task_timing(db, [task.id])[task.id]
    assert t["per_agent"][master.id] == 15 * 60
    assert t["per_agent"][sub.id] == 6 * 60
    assert t["agent"] == 21 * 60  # effort: both agents summed
    assert t["work"] == 15 * 60  # wall clock: the subagent ran inside the master's burst
    assert t["elapsed"] >= 3 * 3600 - 60  # still open: until now


def test_lone_event_counts_a_little_and_activity_durations(db):
    task = ps.create_task(db, "t", workspace="repo")
    agent = ps.upsert_agent(db, "a", "a", workspace="repo")
    ps.join_task(db, agent, task.id)
    activity = ps.create_activity(db, task.id, "x")
    db.query(AgentEvent).delete()
    start = datetime.utcnow() - timedelta(minutes=30)
    activity.actual_start, activity.actual_end, activity.status = start, at(start, 12), "done"
    db.add(AgentEvent(task_id=task.id, agent_id=agent.id, type="note", summary="", payload={}, ts=start))
    db.commit()
    t = ps.task_timing(db, [task.id])[task.id]
    assert t["work"] == ps.MIN_BURST.total_seconds()
    assert t["per_activity"][activity.id] == 12 * 60


def test_timing_on_cards_endpoint_and_digest(client, plan, db):
    task, _ = plan
    agent = ps.upsert_agent(db, "s1", "claude", workspace="repo")
    ps.join_task(db, agent, task["id"])
    base = datetime.utcnow() - timedelta(minutes=20)
    for minute in range(0, 11, 2):
        db.add(AgentEvent(task_id=task["id"], agent_id=agent.id, type="tool_call", summary="", payload={}, ts=at(base, minute)))
    db.commit()
    card = next(t for t in client.get("/api/tasks").json() if t["id"] == task["id"])
    assert card["work_seconds"] >= 10 * 60 and card["elapsed_seconds"] >= card["work_seconds"]
    timing = client.get(f"/api/tasks/{task['id']}/timing").json()
    assert timing["per_agent"][str(agent.id)] >= 10 * 60
    md = client.get("/api/digest.md?days=1").text
    assert "Total working time:" in md and "of work" in md


def test_format_duration():
    assert ps.format_duration(20) == "<1m"
    assert ps.format_duration(45 * 60) == "45m"
    assert ps.format_duration(2 * 3600 + 5 * 60) == "2h 05m"
    assert ps.format_duration(26 * 3600) == "1d 2h"
