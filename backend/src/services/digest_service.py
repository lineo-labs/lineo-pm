"""The digest: what changed in a period, across everything Lineo keeps.

Not a list of tasks but the period's story, grouped by line of work: for each thread that moved,
where it is, the tasks finished or advanced, the decisions taken and the questions still open; then
the work outside threads, the decisions of discussions not tied to a thread, the knowledge pages
created or updated, the discussions, and the tokens spent (with Lineo's share). For the human (a
stand-up, a weekly report, "what happened while I was away") and for agents picking up the work.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import func
from sqlalchemy.orm import Session

from src.db.models import (
    Agent,
    AgentEvent,
    Brainstorm,
    BrainstormNote,
    KnowledgePage,
    PageItem,
    PageRevision,
    Task,
    Thread,
    ThreadBrainstorm,
    ThreadNote,
)
from src.services import plan_service, usage_service

OPEN = ("todo", "in_progress", "paused")


def _task_item(db: Session, task: Task, since: datetime, timing: dict, tokens: dict) -> dict:
    activities = plan_service.task_activities(db, task.id)
    agent_ids = {a.assignee_agent_id for a in activities if a.assignee_agent_id} | {
        row[0] for row in db.query(AgentEvent.agent_id)
        .filter(AgentEvent.task_id == task.id, AgentEvent.agent_id.isnot(None), AgentEvent.ts >= since).distinct()
    }
    agents = sorted({a.name for a in db.query(Agent).filter(Agent.id.in_(agent_ids))}) if agent_ids else []
    first_request = (db.query(AgentEvent).filter(AgentEvent.task_id == task.id, AgentEvent.type == "prompt")
                     .order_by(AgentEvent.id).first())
    t = tokens.get(task.id) or {}
    return {
        "id": task.id,
        "title": task.title,
        "status": task.status,
        "workspace": task.workspace,
        "created_by": task.created_by,
        "summary": task.summary,
        "updated_at": task.updated_at.isoformat(),
        "thread_id": task.thread_id,
        "agents": agents,
        "activities_done": sum(1 for a in activities if a.status == "done"),
        "activities_total": len(activities),
        "request": plan_service.conversation_text(first_request)[:300] if first_request else None,
        "work_seconds": round(timing.get(task.id, {}).get("work", 0)),
        "tokens": t.get("input", 0) + t.get("cache_write", 0) + t.get("output", 0),
    }


def _note(text: str, source: str, source_id: int, title: str | None, ts: datetime, **extra) -> dict:
    return {"text": text, "source": source, "source_id": source_id, "source_title": title, "ts": ts.isoformat(), **extra}


def digest(db: Session, days: int, workspace: str | None = None) -> dict:
    until = datetime.utcnow()
    since = until - timedelta(days=days)

    def in_workspace(query, column):
        return query.filter(column == workspace) if workspace else query

    # tasks touched in the period
    tasks = in_workspace(db.query(Task).filter(Task.updated_at >= since), Task.workspace) \
        .order_by(Task.updated_at.desc()).all()
    ids = [t.id for t in tasks]
    timing = plan_service.task_timing(db, ids)
    tokens = usage_service.totals(db, ids)
    items = {t.id: _task_item(db, t, since, timing, tokens) for t in tasks}

    # threads that moved: touched themselves, or one of their tasks was
    thread_ids = {t.thread_id for t in tasks if t.thread_id}
    thread_ids |= {row[0] for row in in_workspace(db.query(Thread.id).filter(Thread.updated_at >= since), Thread.workspace)}
    threads = db.query(Thread).filter(Thread.id.in_(thread_ids)).all() if thread_ids else []
    feeds: dict[int, set[int]] = {}
    for link in db.query(ThreadBrainstorm).filter(ThreadBrainstorm.thread_id.in_(thread_ids)) if thread_ids else []:
        feeds.setdefault(link.brainstorm_id, set()).add(link.thread_id)

    # decisions and open questions of the period, wherever they were noted
    titles = {b.id: b.title for b in db.query(Brainstorm.id, Brainstorm.title)}
    bnotes = (db.query(BrainstormNote).join(Brainstorm, Brainstorm.id == BrainstormNote.brainstorm_id)
              .filter(BrainstormNote.created_at >= since, BrainstormNote.kind.in_(("decision", "question"))))
    bnotes = in_workspace(bnotes, Brainstorm.workspace).order_by(BrainstormNote.id).all()
    tnotes = db.query(ThreadNote).filter(ThreadNote.created_at >= since, ThreadNote.thread_id.in_(thread_ids)) \
        .order_by(ThreadNote.id).all() if thread_ids else []
    thread_titles = {t.id: t.title for t in threads}

    per_thread: dict[int, dict] = {t.id: {"decisions": [], "questions": []} for t in threads}
    loose_decisions, open_questions = [], []
    for note in bnotes:
        entry = _note(note.text, "brainstorm", note.brainstorm_id, titles.get(note.brainstorm_id), note.created_at)
        targets = feeds.get(note.brainstorm_id, set())
        if note.kind == "decision":
            for thread_id in targets:
                per_thread[thread_id]["decisions"].append(entry)
            if not targets:
                loose_decisions.append(entry)
        elif not note.resolved:
            for thread_id in targets:
                per_thread[thread_id]["questions"].append(entry)
            if not targets:
                open_questions.append(entry)
    for note in tnotes:
        entry = _note(note.text, "thread", note.thread_id, thread_titles.get(note.thread_id), note.created_at)
        if note.kind == "decision":
            per_thread[note.thread_id]["decisions"].append(entry)
        elif not note.resolved:
            per_thread[note.thread_id]["questions"].append(entry)

    thread_out = []
    for thread in sorted(threads, key=lambda t: t.updated_at, reverse=True):
        line = _line(db, thread.id)
        thread_out.append({
            "id": thread.id, "title": thread.title, "status": thread.status, "goal": thread.goal,
            "summary": thread.summary,
            "stops": [{"id": s.id, "title": s.title, "status": s.status} for s in line],
            # in line order, only the stops that moved in the period
            "tasks": [items[s.id] for s in line if s.id in items],
            **per_thread[thread.id],
        })

    # knowledge created or updated in the period
    revisions = (db.query(PageRevision).join(KnowledgePage, KnowledgePage.id == PageRevision.page_id)
                 .filter(PageRevision.created_at >= since))
    revisions = in_workspace(revisions, KnowledgePage.workspace).order_by(PageRevision.id).all()
    pages: dict[int, dict] = {}
    for revision in revisions:
        page = db.get(KnowledgePage, revision.page_id)
        entry = pages.setdefault(page.id, {"id": page.id, "title": page.title, "what": page.what, "changes": [],
                                           "tasks": [], "created": False})
        entry["changes"].append(revision.change)
        entry["created"] = entry["created"] or revision.change.startswith("created") or "started" in revision.change
        if revision.task_id and revision.task_id not in entry["tasks"]:
            entry["tasks"].append(revision.task_id)
    page_questions = (db.query(PageItem).filter(PageItem.page_id.in_(list(pages)), PageItem.kind == "question",
                                                PageItem.resolved.is_(False), PageItem.created_at >= since).all()
                      if pages else [])
    for item in page_questions:
        open_questions.append(_note(item.text, "page", item.page_id, pages[item.page_id]["title"], item.created_at))

    # discussions of the period (with something in them)
    brainstorms = in_workspace(db.query(Brainstorm).filter(Brainstorm.updated_at >= since), Brainstorm.workspace) \
        .order_by(Brainstorm.updated_at.desc()).all()
    new_notes = dict(db.query(BrainstormNote.brainstorm_id, func.count()).filter(BrainstormNote.created_at >= since)
                     .group_by(BrainstormNote.brainstorm_id).all())
    discussions = [{"id": b.id, "title": b.title, "summary": b.summary, "new_notes": new_notes.get(b.id, 0),
                    "threads": sorted(feeds.get(b.id, set()))}
                   for b in brainstorms if b.title or new_notes.get(b.id)]

    finished = [t for t in tasks if t.status == "done"]
    token_sums = {k: sum(tokens.get(i, {}).get(k, 0) for i in ids)
                  for k in ("input", "cache_write", "output", "lineo_in", "lineo_out")}
    fresh = token_sums["input"] + token_sums["cache_write"] + token_sums["output"]
    lineo = token_sums["lineo_in"] + token_sums["lineo_out"]
    decisions_count = sum(len(t["decisions"]) for t in thread_out) + len(loose_decisions)
    questions_count = sum(len(t["questions"]) for t in thread_out) + len(open_questions)
    return {
        "since": since.isoformat(), "until": until.isoformat(), "days": days, "workspace": workspace,
        "totals": {
            "tasks_finished": len(finished),
            "tasks_moving": sum(1 for t in tasks if t.status in OPEN),
            "decisions": decisions_count,
            "pages": len(pages),
            "open_questions": questions_count,
            "work_seconds": sum(i["work_seconds"] for i in items.values()),
            "tokens": fresh,
            "lineo_share": round(lineo / fresh * 100) if fresh else 0,
        },
        "threads": thread_out,
        "other_tasks": [items[t.id] for t in tasks if not t.thread_id or t.thread_id not in thread_ids],
        "decisions": loose_decisions,
        "pages": list(pages.values()),
        "discussions": discussions,
        "open_questions": open_questions,
    }


def _line(db: Session, thread_id: int) -> list[Task]:
    return db.query(Task).filter(Task.thread_id == thread_id).order_by(Task.thread_order, Task.id).all()


STATUS_MARK = {"done": "✓", "in_progress": "▶", "paused": "Ⅱ", "todo": "○", "cancelled": "✗"}


def first_sentence(text: str, limit: int = 160) -> str:
    """The gist of a summary: its first sentence, cut at `limit`."""
    text = " ".join(text.split())
    for end in (". ", "; "):
        if end in text[:limit]:
            return text[: text.index(end, 0, limit) + 1].rstrip(";")
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _task_line(task: dict) -> str:
    parts = [f"- {STATUS_MARK.get(task['status'], '·')} #{task['id']} {task['title']}"]
    if task["summary"] and task["status"] == "done":
        parts.append(f" — {first_sentence(task['summary'])}")
    elif task["activities_total"]:
        parts.append(f" — {task['activities_done']}/{task['activities_total']} activities")
    return "".join(parts)


def markdown(data: dict) -> str:
    period = "today" if data["days"] == 1 else f"the last {data['days']} days"
    where = f" — {data['workspace']}" if data.get("workspace") else ""
    t = data["totals"]
    lines = [f"# What changed {period}{where}", ""]
    facts = [f"{t['tasks_finished']} tasks finished", f"{t['tasks_moving']} in progress", f"{t['decisions']} decisions",
             f"{t['pages']} pages updated", f"{t['open_questions']} open questions"]
    if t["work_seconds"]:
        facts.append(f"{plan_service.format_duration(t['work_seconds'])} of work")
    if t["tokens"]:
        facts.append(f"{t['tokens']:,} tokens (Lineo {t['lineo_share']}%)")
    lines += [" · ".join(facts), ""]

    for thread in data["threads"]:
        done = sum(1 for s in thread["stops"] if s["status"] == "done")
        lines += [f"## ⟿ {thread['title']} ({thread['status']}, {done}/{len(thread['stops'])} stops)", ""]
        if thread["goal"]:
            lines.append(f"_Goal: {thread['goal']}_")
        if thread["summary"]:
            lines.append(f"**Where we are:** {thread['summary']}")
        if thread["goal"] or thread["summary"]:
            lines.append("")
        lines += [_task_line(task) for task in thread["tasks"]]
        if thread["decisions"]:
            lines += ["", "Decisions:"] + [f"- ✅ {d['text']}" for d in thread["decisions"]]
        if thread["questions"]:
            lines += ["", "Open questions:"] + [f"- ❓ {q['text']}" for q in thread["questions"]]
        lines.append("")
    if data["other_tasks"]:
        lines += ["## Other work", ""] + [_task_line(task) for task in data["other_tasks"]] + [""]
    if data["decisions"]:
        lines += ["## Decisions in discussions", ""]
        lines += [f"- ✅ {d['text']} _({d['source_title'] or 'brainstorm #%d' % d['source_id']})_" for d in data["decisions"]]
        lines.append("")
    if data["pages"]:
        lines += ["## Knowledge", ""]
        for page in data["pages"]:
            verb = "new" if page["created"] else "updated"
            lines.append(f"- 📄 {page['title']} ({verb})" + (f" — {page['what']}" if page["what"] else ""))
        lines.append("")
    if data["discussions"]:
        lines += ["## Discussions", ""]
        for b in data["discussions"]:
            title = b["title"] or "Untitled discussion"
            lines.append(f"- ✺ {title}" + (f" — {b['summary']}" if b["summary"] else ""))
        lines.append("")
    if data["open_questions"]:
        lines += ["## Open questions", ""]
        lines += [f"- ❓ {q['text']} _({q['source_title'] or q['source']})_" for q in data["open_questions"]]
        lines.append("")
    if len(lines) <= 4:
        lines.append("_Nothing happened in this period._")
    return "\n".join(lines).rstrip() + "\n"
