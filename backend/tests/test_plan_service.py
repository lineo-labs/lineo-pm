import pytest

from src.services import plan_service as ps


def make_task(db, titles=("a", "b", "c")):
    task = ps.create_task(db, "t", workspace="repo")
    items = [ps.create_activity(db, task.id, t) for t in titles]
    return task, items


def agent_on(db, key, task, name=None, parent=None):
    agent = ps.upsert_agent(db, key, name or key, parent_key=parent, workspace="repo")
    if parent is None:
        ps.join_task(db, agent, task.id)
    db.refresh(agent)
    return agent


def test_create_inserts_after_and_bumps_version(db):
    task, (a, b, c) = make_task(db)
    e = ps.create_activity(db, task.id, "e", after_activity_id=a.id)
    assert [x.title for x in ps.task_activities(db, task.id)] == ["a", "e", "b", "c"]
    db.refresh(task)
    assert task.version == 4 and e.created_at_version == 4


def test_agent_started_task_is_owned_and_in_progress(db):
    agent = ps.upsert_agent(db, "s1", "master", workspace="repo")
    task = ps.create_task(db, "fix login", agent=agent, activities=[{"title": "x"}, {"title": "y"}])
    db.refresh(agent)
    assert task.status == "in_progress" and task.created_by == "agent" and task.owner_agent_id == agent.id
    assert agent.task_id == task.id and task.workspace == "repo"
    assert [a.title for a in ps.task_activities(db, task.id)] == ["x", "y"]


def test_join_moves_human_task_in_progress_and_subagents_follow(db):
    task, _ = make_task(db)
    assert task.status == "todo"
    master = agent_on(db, "s1", task)
    sub = agent_on(db, "s1:x", task, "Explore", parent="s1")
    db.refresh(task)
    assert task.status == "in_progress" and task.owner_agent_id == master.id
    assert sub.task_id == task.id and sub.parent_agent_id == master.id


def test_cannot_join_cancelled_task(db):
    task, _ = make_task(db)
    ps.set_task_status(db, task, "cancelled")
    agent = ps.upsert_agent(db, "s1", "m")
    with pytest.raises(ps.Conflict):
        ps.join_task(db, agent, task.id)


def test_claim_is_exclusive(db):
    task, (a, *_rest) = make_task(db)
    one, two = agent_on(db, "s1", task), agent_on(db, "s2", task)
    ps.claim_activity(db, one, a.id)
    with pytest.raises(ps.Conflict):
        ps.claim_activity(db, two, a.id)
    assert ps.claim_activity(db, one, a.id).assignee_agent_id == one.id


def test_next_activity_skips_claimed_and_done(db):
    task, (a, b, c) = make_task(db)
    agent = agent_on(db, "s1", task)
    ps.claim_activity(db, agent, a.id)
    assert ps.next_activity(db, task.id).id == b.id
    ps.complete_activity(db, agent, a.id, "ok")
    assert ps.next_activity(db, task.id).id == b.id


def test_changes_since_classifies_and_excludes_own_edits(db):
    task, (a, b, c) = make_task(db)
    agent = agent_on(db, "s1", task)
    v = task.version
    ps.edit_activity(db, b, {"title": "b2"})
    ps.delete_activity(db, c)
    ps.create_activity(db, task.id, "e")
    ps.create_activity(db, task.id, "mine", agent=agent)
    changes = ps.changes_since(db, task.id, v, exclude_agent_id=agent.id)
    assert [x.title for x in changes["added"]] == ["e"]
    assert [x.title for x in changes["modified"]] == ["b2"]
    assert [x.title for x in changes["removed"]] == ["c"]


def test_pending_notice_reports_human_edits_once(db):
    task, (a, b, c) = make_task(db)
    agent = agent_on(db, "s1", task)
    assert ps.pending_notice(db, agent) is None
    ps.edit_activity(db, b, {"description": "do it differently"})
    ps.create_activity(db, task.id, "e")
    ps.send_message(db, task.id, "please hurry")
    notice = ps.pending_notice(db, agent)
    assert "~ modified" in notice and "+ added" in notice and "HUMAN: please hurry" in notice
    assert ps.pending_notice(db, agent) is None
    ps.edit_task(db, task, {"description": "new goal"})
    assert "THE TASK ITSELF WAS UPDATED" in ps.pending_notice(db, agent)


def test_hold_reasons(db):
    task, (a, *_rest) = make_task(db)
    agent = agent_on(db, "s1", task)
    assert ps.hold_reason(db, agent) is None
    ps.set_task_status(db, task, "paused")
    assert ps.hold_reason(db, agent)[0] == "paused"
    ps.resume_task(db, task)
    assert task.status == "in_progress" and ps.hold_reason(db, agent) is None
    ps.set_task_status(db, task, "cancelled")
    assert ps.hold_reason(db, agent)[0] == "cancelled"


def test_messages_direct_and_broadcast(db):
    task, _ = make_task(db)
    one, two = agent_on(db, "s1", task), agent_on(db, "s2", task)
    ps.send_message(db, task.id, "for two", sender=one, to_agent_id=two.id)
    ps.send_message(db, task.id, "for all", sender=one)
    assert [m.body for m in ps.unread_messages(db, two)] == ["for two", "for all"]
    assert ps.unread_messages(db, one) == []


def test_finish_task(db):
    task, _ = make_task(db)
    agent = agent_on(db, "s1", task)
    ps.finish_task(db, agent, "all good", force=True)
    db.refresh(task)
    assert task.status == "done" and task.summary == "all good"


def test_reorder_requires_full_list(db):
    task, (a, b, c) = make_task(db)
    with pytest.raises(ps.PlanError):
        ps.reorder_activities(db, task.id, [a.id, b.id])
    ps.reorder_activities(db, task.id, [c.id, a.id, b.id])
    assert [x.title for x in ps.task_activities(db, task.id)] == ["c", "a", "b"]


def test_transcript_is_stored_on_current_activity(db):
    task, (a, *_rest) = make_task(db)
    agent = agent_on(db, "s1", task)
    ps.claim_activity(db, agent, a.id)
    added = ps.add_transcript(db, agent, [
        {"kind": "thinking", "text": "I should read the router first"},
        {"kind": "text", "text": "Reading the router."},
        {"kind": "tool_use", "text": "ignored"},
        {"kind": "text", "text": "  "},
    ])
    assert added == 2
    from src.db.models import AgentEvent
    rows = db.query(AgentEvent).filter(AgentEvent.type.in_(("thinking", "said"))).all()
    assert {r.activity_id for r in rows} == {a.id}
    assert rows[0].payload["text"] == "I should read the router first"


def test_own_task_status_change_is_not_notified(db):
    task, _ = make_task(db)
    agent = agent_on(db, "s1", task)
    other = agent_on(db, "s2", task)
    assert ps.pending_notice(db, agent) is None and ps.pending_notice(db, other) is None
    ps.finish_task(db, agent, "done", force=True)
    assert ps.pending_notice(db, agent) is None
    assert "THE TASK ITSELF WAS UPDATED" in ps.pending_notice(db, other)


def test_notice_is_a_diff_unless_many_changes(db):
    task, (a, b, c) = make_task(db)
    agent = agent_on(db, "s1", task)
    ps.edit_activity(db, b, {"description": "use postgres"})
    notice = ps.pending_notice(db, agent)
    assert "use postgres" in notice and "open_item" in notice
    assert "TASK #" not in notice  # no full task for a small change
    for i in range(ps.FULL_TASK_THRESHOLD + 1):
        ps.create_activity(db, task.id, f"n{i}")
    assert "TASK #" in ps.pending_notice(db, agent)


def test_start_and_finish_shortcuts(db):
    agent = ps.upsert_agent(db, "s1", "master", workspace="repo")
    task = ps.create_task(db, "quick fix", agent=agent, activities=[{"title": "fix"}])
    db.refresh(agent)
    first = ps.claim_activity(db, agent, ps.next_activity(db, task.id).id)
    assert ps.pending_notice(db, agent) is None
    ps.finish_task(db, agent, "fixed it")
    assert ps.pending_notice(db, agent) is None  # completing its own activity doesn't count
    db.refresh(first)
    db.refresh(task)
    assert first.status == "done" and first.result == "fixed it" and task.status == "done"


def test_finish_refuses_with_open_activities(db):
    task, (a, b, c) = make_task(db)
    agent = agent_on(db, "s1", task)
    ps.claim_activity(db, agent, a.id)
    with pytest.raises(ps.Conflict) as error:
        ps.finish_task(db, agent, "done")
    assert f"#{b.id} b (todo)" in str(error.value) and f"#{a.id}" not in str(error.value)
    ps.complete_activity(db, agent, b.id, "did b")
    ps.delete_activity(db, c, agent=agent)
    ps.finish_task(db, agent, "all done")  # a is the agent's own in-progress activity: completed with it
    db.refresh(a)
    db.refresh(task)
    assert task.status == "done" and a.status == "done"


def test_finish_counts_blocked_as_open(db):
    task, (a, b) = make_task(db, ("a", "b"))
    agent = agent_on(db, "s1", task)
    ps.complete_activity(db, agent, a.id, "ok")
    ps.claim_activity(db, agent, b.id)
    ps.edit_activity(db, b, {"status": "blocked"}, agent=agent)
    assert [x.id for x in ps.unfinished_activities(db, agent)] == [b.id]


def test_status_lists_the_other_agents_still_at_work(db):
    task, _ = make_task(db)
    me, other, gone = (agent_on(db, key, task) for key in ("me", "other", "gone"))
    ps.set_agent_status(db, gone, "done")
    listed = ps.render_agents(db, me)
    assert "other" in listed and "gone" not in listed and "- me " not in listed
    ps.set_agent_status(db, other, "done")
    assert ps.render_agents(db, me) is None


def test_claiming_without_an_id_goes_to_the_next_free_activity(db):
    task, (a, b, c) = make_task(db)
    first, second = agent_on(db, "s1", task), agent_on(db, "s2", task)
    assert [ps.claim_next(db, x).id for x in (first, second, first)] == [a.id, b.id, c.id]
    assert ps.claim_next(db, second) is None
