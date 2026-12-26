"""Knowledge pages: what the project knows, by topic, compiled by the agents that do the work.

Tasks, threads and brainstorms are the diary — what was done and discussed. A page is the manual:
one topic (a component, a concept, a choice) with what it is, how it works now, the decisions with
their why, the pitfalls, where it lives in the code and the open questions; every item points back
to the task or brainstorm it comes from. Only agents write pages: when one finishes a task, Lineo
proposes the pages the task likely touches and asks it to update them (or start one); an agent
starting related work gets the essentials of the matching pages. Pages export to Markdown.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from datetime import datetime

from sqlalchemy import func
from sqlalchemy.orm import Session

from src.db.models import (
    Agent, Brainstorm, BrainstormNote, KnowledgePage, PageItem, PageRevision, Task, Thread, ThreadNote,
)
from src.db.models.knowledge import PAGE_ITEM_KINDS
from src.services import plan_service
from src.services.plan_service import NotFound, PlanError

ITEM_LABELS = {"decision": "Decisions", "pitfall": "Pitfalls", "code": "Where it lives in the code",
               "question": "Open questions"}
ITEM_ICONS = {"decision": "✅", "pitfall": "⚠", "code": "⌗", "question": "❓"}
# pages proposed to an agent finishing a task, and given to one starting related work
PAGES_PER_TASK = 3
# pages proposed when a task ends: a list of titles costs little, a page left behind goes stale
PAGES_AT_FINISH = 4
# ... those that score at least this share of the best one
NEAR_BEST = 0.6
# ... and share a word of their title with the task, or this many of the rest
SHARED_WORDS = 5


def get(db: Session, page_id: int) -> KnowledgePage:
    page = db.get(KnowledgePage, page_id)
    if page is None:
        raise NotFound(f"Page {page_id} not found")
    return page


def items_of(db: Session, page_id: int) -> list[PageItem]:
    return db.query(PageItem).filter(PageItem.page_id == page_id).order_by(PageItem.id.asc()).all()


def revisions_of(db: Session, page_id: int) -> list[PageRevision]:
    return db.query(PageRevision).filter(PageRevision.page_id == page_id).order_by(PageRevision.id.desc()).all()


def task_ids_of(db: Session, page_id: int) -> list[int]:
    """Tasks that shaped the page, oldest first."""
    rows = (db.query(PageRevision.task_id, func.min(PageRevision.id)).filter(PageRevision.page_id == page_id,
                                                                          PageRevision.task_id.isnot(None))
            .group_by(PageRevision.task_id).order_by(func.min(PageRevision.id)).all())
    return [task_id for task_id, _ in rows]


def pages_of_task(db: Session, task_id: int) -> list[KnowledgePage]:
    """Pages a task created or updated."""
    return sorted(pages_of_tasks(db, [task_id]), key=lambda p: p.title)


def pages_of_tasks(db: Session, task_ids: list[int]) -> list[KnowledgePage]:
    """Pages any of these tasks created or updated, last updated first."""
    if not task_ids:
        return []
    ids = [row[0] for row in db.query(PageRevision.page_id).filter(PageRevision.task_id.in_(task_ids)).distinct()]
    return (db.query(KnowledgePage).filter(KnowledgePage.id.in_(ids))
            .order_by(KnowledgePage.updated_at.desc(), KnowledgePage.id.desc()).all()) if ids else []


# --------------------------------------------------------------------------- writing (agents only)

def update_page(
    db: Session,
    agent: Agent,
    page_id: int | None = None,
    title: str | None = None,
    what: str | None = None,
    how: str | None = None,
    add: list[dict] | None = None,
    resolve: list[int] | None = None,
    remove: list[int] | None = None,
    change: str | None = None,
    brainstorm_id: int | None = None,
    outdated: bool | None = None,
) -> tuple[KnowledgePage, list[PageItem], list[str]]:
    """Create a page (no `page_id`, a `title`) or change only what changed in one.

    `add` items are decisions (with their why), pitfalls, code pointers or open questions, sourced to
    the agent's task (and `brainstorm_id` when they come from a discussion); `resolve` closes items
    (answered questions, fixed pitfalls), `remove` deletes wrong ones; `outdated` sets the page aside
    (or brings it back). Each call is a revision.
    Returns the page, the items added and what changed, in words.
    """
    task = db.get(Task, agent.task_id) if agent.task_id else None
    now = datetime.utcnow()
    changes: list[str] = []
    if page_id is None:
        title = (title or "").strip()[:255]
        if not title:
            raise PlanError("A new page needs a title (or pass page_id to update one: see search)")
        page = KnowledgePage(title=title, workspace=agent.workspace or (task.workspace if task else None),
                             created_at=now, updated_at=now)
        db.add(page)
        db.flush()
        changes.append("created")
    else:
        page = get(db, page_id)
        if title and title.strip() and title.strip() != page.title:
            page.title = title.strip()[:255]
            changes.append("renamed")
    for field, value in (("what", what), ("how", how)):
        if value is not None:
            setattr(page, field, value.strip() or None)
            changes.append(f"{field} rewritten")
    if outdated is not None and outdated != bool(page.outdated):
        page.outdated = outdated
        changes.append("marked outdated" if outdated else "current again")
    added: list[PageItem] = []
    for item in add or []:
        kind = str(item.get("kind") or "").strip().lower()
        text = str(item.get("text") or "").strip()
        if kind not in PAGE_ITEM_KINDS:
            raise PlanError(f"Invalid item kind '{kind}', expected one of {', '.join(PAGE_ITEM_KINDS)}")
        if text:
            added.append(PageItem(page_id=page.id, kind=kind, text=text[:4000], resolved=False,
                                  task_id=task.id if task else None, brainstorm_id=brainstorm_id, created_at=now))
    db.add_all(added)
    if added:
        changes.append(f"{len(added)} item{'' if len(added) == 1 else 's'} added")
    for ids, verb in ((resolve or [], "resolved"), (remove or [], "removed")):
        for item_id in ids:
            item = db.get(PageItem, item_id)
            if item is None or item.page_id != page.id:
                raise NotFound(f"Item {item_id} not found on page {page.id}")
            if verb == "resolved":
                item.resolved = True
            else:
                db.delete(item)
        if ids:
            changes.append(f"{len(ids)} {verb}")
    if not changes:
        raise PlanError("Nothing to change: pass what, how, add, resolve, remove or outdated")
    page.updated_at = now
    page.updated_by_agent_id = agent.id
    page.updated_by_task_id = task.id if task else None
    db.add(PageRevision(page_id=page.id, task_id=task.id if task else None, agent_id=agent.id,
                        change=(change or "").strip()[:500] or ", ".join(changes), created_at=now))
    db.commit()
    db.refresh(page)
    return page, added, changes


def set_outdated(db: Session, page: KnowledgePage, outdated: bool) -> KnowledgePage:
    """The human sets a page aside, or brings it back."""
    if bool(page.outdated) != outdated:
        now = datetime.utcnow()
        page.outdated, page.updated_at = outdated, now
        page.updated_by_agent_id = page.updated_by_task_id = None
        db.add(PageRevision(page_id=page.id, change="marked outdated" if outdated else "current again", created_at=now))
        db.commit()
        db.refresh(page)
    return page


def delete(db: Session, page: KnowledgePage) -> None:
    db.query(PageItem).filter(PageItem.page_id == page.id).delete()
    db.query(PageRevision).filter(PageRevision.page_id == page.id).delete()
    db.delete(page)
    db.commit()


# --------------------------------------------------------------------------- finding

def listing(db: Session, workspace: str | None = None, query: str | None = None,
            current: bool = False) -> list[KnowledgePage]:
    """Pages by title, or the ones about `query`; `current` leaves the outdated ones out."""
    q = db.query(KnowledgePage)
    if current:
        q = q.filter(KnowledgePage.outdated.is_(False))
    if workspace:
        q = q.filter(KnowledgePage.workspace == workspace)
    pages = q.order_by(KnowledgePage.title.asc()).all()
    if query:
        return [p for _, p in rank(db, query, None, pages, threshold_free=True)]
    return pages


def rank(db: Session, title: str, description: str | None, pages: list[KnowledgePage],
         threshold_free: bool = False) -> list[tuple[float, KnowledgePage]]:
    """Pages about `title` (+ `description`): their title and what-it-is weigh fully, the rest half."""
    if not pages:
        return []
    items: dict[int, list[str]] = {}
    for item in db.query(PageItem).filter(PageItem.page_id.in_([p.id for p in pages])):
        items.setdefault(item.page_id, []).append(item.text)
    candidates = [(p, p.title, p.what or "", " ".join([p.how or "", *items.get(p.id, [])]), 0.0) for p in pages]
    if not threshold_free:
        return plan_service.rank_similar(title, description, candidates, head_coverage=True)
    # a search: any page sharing a meaningful word, best first
    words = plan_service._keywords(f"{title} {description or ''}")
    scored = []
    for page, head, more, body, _ in candidates:
        text = plan_service._keywords(f"{head} {more} {body}")
        shared = words & text
        if shared:
            scored.append((len(shared) / max(len(words), 1), page))
    return sorted(scored, key=lambda x: -x[0])


def for_task(db: Session, task: Task) -> list[KnowledgePage]:
    """Pages a task is likely about (by its title, description, summary and activities)."""
    pages = listing(db, task.workspace, current=True)
    activities = " ".join(a.title for a in plan_service.task_activities(db, task.id))
    text = " ".join(filter(None, [task.description, task.summary, activities]))
    return [p for _, p in rank(db, task.title, text, pages)][:PAGES_PER_TASK]


def decisions(db: Session, workspace: str | None = None) -> list[dict]:
    """Every decision that still holds, wherever it was written (pages, threads, brainstorms), newest first."""
    found: list[dict] = []
    for model, parent, link, kind, still in (
        (PageItem, KnowledgePage, PageItem.page_id, "page", (PageItem.resolved.is_(False), KnowledgePage.outdated.is_(False))),
        (ThreadNote, Thread, ThreadNote.thread_id, "thread", ()),
        (BrainstormNote, Brainstorm, BrainstormNote.brainstorm_id, "brainstorm", (BrainstormNote.superseded.is_(False),)),
    ):
        query = db.query(model, parent).join(parent, parent.id == link).filter(model.kind == "decision", *still)
        if workspace:
            query = query.filter(parent.workspace == workspace)
        found += [{"text": note.text, "source": kind, "source_id": owner.id, "source_title": owner.title,
                   "workspace": owner.workspace, "task_id": getattr(note, "task_id", None), "created_at": note.created_at}
                  for note, owner in query]
    unique: dict[str, dict] = {}  # one copied from a discussion to a page or a thread is listed once, where it went
    for item in found:
        unique.setdefault(" ".join(item["text"].split()).lower(), item)
    return sorted(unique.values(), key=lambda d: d["created_at"], reverse=True)


# --------------------------------------------------------------------------- reading

def render(db: Session, page: KnowledgePage) -> str:
    """A page for an agent, with item ids (to resolve or remove them)."""
    lines = [f"PAGE #{page.id} {page.title}" + (f" [{page.workspace}]" if page.workspace else "")]
    if page.outdated:
        lines.append("OUTDATED: it no longer holds, kept as history.")
    if page.what:
        lines.append(f"What it is: {page.what}")
    if page.how:
        lines.append(f"How it works: {page.how}")
    items = items_of(db, page.id)
    for kind in PAGE_ITEM_KINDS:
        of_kind = [i for i in items if i.kind == kind]
        if of_kind:
            lines.append(f"{ITEM_LABELS[kind]}:")
            lines += [f"  {ITEM_ICONS[kind]} [#{i.id}] {i.text}" + (" (closed)" if i.resolved else "") + _source(i)
                      for i in of_kind]
    tasks = task_ids_of(db, page.id)
    if tasks:
        lines.append("Shaped by tasks: " + ", ".join(f"#{t}" for t in tasks))
    return "\n".join(lines)


def _source(item: PageItem) -> str:
    parts = [f"task #{item.task_id}" if item.task_id else None,
             f"brainstorm #{item.brainstorm_id}" if item.brainstorm_id else None]
    parts = [p for p in parts if p]
    return f"  ← {', '.join(parts)}" if parts else ""


def brief(db: Session, page: KnowledgePage) -> str:
    """The essentials for an agent starting related work: what it is, decisions, pitfalls, code."""
    lines = [f"📄 #{page.id} {page.title}" + (f" — {page.what}" if page.what else "")]
    for item in items_of(db, page.id):
        if item.kind in ("decision", "pitfall", "code") and not item.resolved:
            lines.append(f"   {ITEM_ICONS[item.kind]} {item.text}")
    return "\n".join(lines)


def context_for(db: Session, task: Task) -> str | None:
    pages = for_task(db, task)
    if not pages:
        return None
    return ("Knowledge that may apply (decisions, pitfalls, code — open_item('p<id>') for the whole page):\n"
            + "\n".join(brief(db, p) for p in pages))


def touched_by(db: Session, task: Task, exclude: set[int] = frozenset()) -> list[KnowledgePage]:
    """Pages a finished task may have made out of date, best first: the ones it names (p12), then the ones
    sharing words with it, weighing rare words, its title and theirs more.

    Unlike `for_task` it would rather propose one too many: measured on the tasks of this project that had
    updated pages, asking for a close match (`rank`) found 1 of 18, this 15.
    """
    pages = [p for p in listing(db, task.workspace, current=True) if p.id not in exclude]
    if not pages:
        return []
    activities = plan_service.task_activities(db, task.id)
    body = " ".join(filter(None, [task.description, task.summary, *(a.title for a in activities),
                                  *(a.result for a in activities)]))
    named = {int(n) for n in re.findall(r"\bp(\d+)\b", f"{task.title} {body}")}
    in_title, words = plan_service._keywords(task.title), plan_service._keywords(f"{task.title} {body}")
    items: dict[int, list[str]] = {}
    for page_id, text in db.query(PageItem.page_id, PageItem.text).filter(PageItem.page_id.in_([p.id for p in pages])):
        items.setdefault(page_id, []).append(text)
    weights: dict[int, dict[str, float]] = {}  # page -> its words, by where they are
    for page in pages:
        weights[page.id] = {w: 1.0 for w in plan_service._keywords(" ".join([page.how or "", *items.get(page.id, [])]))}
        weights[page.id].update({w: 1.5 for w in plan_service._keywords(page.what)})
        weights[page.id].update({w: 3.0 for w in plan_service._keywords(page.title)})
    spread = Counter(w for page_words in weights.values() for w in page_words)
    scored = []
    for page in pages:
        page_words = weights[page.id]
        shared = words & page_words.keys()
        if page.id in named:
            scored.append((math.inf, page))
        elif len(shared) >= SHARED_WORDS or any(page_words[w] == 3.0 for w in shared):
            score = sum(page_words[w] * (2 if w in in_title else 1) * math.log((len(pages) + 1) / spread[w]) for w in shared)
            scored.append((score / math.sqrt(sum(v * v for v in page_words.values())), page))
    best = max((s for s, _ in scored if s != math.inf), default=0)
    return [p for s, p in sorted(scored, key=lambda x: -x[0]) if s >= NEAR_BEST * best][:PAGES_AT_FINISH]


def finish_reminder(db: Session, task: Task) -> str:
    """Ask the agent that just finished a task to bring the knowledge up to date."""
    written = pages_of_task(db, task.id)
    pages = touched_by(db, task, exclude={p.id for p in written})
    done = f"This task already updated {', '.join(f'p{p.id} {p.title}' for p in written)}. " if written else ""
    if pages:
        listed = "\n".join(f"- page #{p.id} {p.title}" for p in pages)
        target = (f"{done}These{' other' if written else ''} pages may be about it:\n{listed}\nUpdate the ones this task "
                  f"changed: update_page(page_id=…, …) — only what changed")
    elif written:
        target = f"{done}No other page looks related"
    else:
        target = "No page covers this yet"
    return (f"Keep the project's knowledge current. {target}; or start one for a topic this task is about "
            "(update_page(title=…, what=…, how=…, add=[…])). Pages hold what it is, how it works now, decisions "
            "with their why, pitfalls, where it lives in the code, open questions. Skip it if the task taught "
            "nothing lasting.")


def render_list(db: Session, pages: list[KnowledgePage], limit: int = 30) -> str:
    if not pages:
        return "No pages."
    counts = dict(db.query(PageItem.page_id, func.count()).filter(PageItem.page_id.in_([p.id for p in pages]))
                  .group_by(PageItem.page_id).all())
    out = ["PAGES:"]
    for page in pages[:limit]:
        out.append(f"- #{page.id} {page.title}{' (outdated)' if page.outdated else ''} — {counts.get(page.id, 0)} items, updated {page.updated_at:%Y-%m-%d}"
                   + (f"\n  {page.what[:160]}" if page.what else ""))
    if len(pages) > limit:
        out.append(f"... and {len(pages) - limit} more: narrow with query.")
    return "\n".join(out)


def markdown(db: Session, page: KnowledgePage) -> str:
    """A page as Markdown, for the repository or anywhere else."""
    lines = [f"# {page.title}", ""]
    if page.outdated:
        lines += ["_Outdated: it no longer holds, kept as history._", ""]
    if page.what:
        lines += [page.what, ""]
    if page.how:
        lines += ["## How it works", "", page.how, ""]
    items = items_of(db, page.id)
    for kind in PAGE_ITEM_KINDS:
        of_kind = [i for i in items if i.kind == kind and not (kind == "question" and i.resolved)]
        if of_kind:
            lines += [f"## {ITEM_LABELS[kind]}", ""]
            for item in of_kind:
                source = _source(item).replace("  ← ", " — ")
                lines.append(f"- {'~~' + item.text + '~~' if item.resolved else item.text}{source}")
            lines.append("")
    tasks = task_ids_of(db, page.id)
    lines.append(f"_Compiled by Lineo agents{' from tasks ' + ', '.join(f'#{t}' for t in tasks) if tasks else ''}; "
                 f"updated {page.updated_at:%Y-%m-%d}._")
    return "\n".join(lines) + "\n"


def markdown_all(db: Session, workspace: str | None = None) -> str:
    pages = listing(db, workspace)
    if not pages:
        return "# Knowledge\n\n_No pages yet._\n"
    toc = ["# Knowledge" + (f" — {workspace}" if workspace else ""), ""]
    toc += [f"- [{p.title}](#{slug(p.title)})" for p in pages]
    return "\n".join(toc) + "\n\n" + "\n---\n\n".join(markdown(db, p).replace("# ", "## ", 1).replace("\n## ", "\n### ")
                                                     for p in pages)


def slug(title: str) -> str:
    """A file name / anchor for a page title."""
    out = "".join(c.lower() if c.isalnum() else "-" for c in title)
    while "--" in out:
        out = out.replace("--", "-")
    return out.strip("-") or "page"
