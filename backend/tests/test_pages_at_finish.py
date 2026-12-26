"""The pages proposed when a task ends."""

from src.services import knowledge_service as ks
from src.services import plan_service as ps


def test_pages_about_the_task_are_proposed_and_the_written_ones_acknowledged(db):
    agent = ps.upsert_agent(db, "me", "claude", workspace="repo")
    page = {}
    for title, what in (("Brainstorms", "discussions the human keeps"), ("Tokens", "what each reply costs"),
                        ("Migrations", "how the schema changes"), ("Threads", "lines of work toward a goal")):
        page[title], *_ = ks.update_page(db, agent, title=title, what=what)
    named = page["Migrations"].id
    task = ps.create_task(db, "Merge the pages on brainstorms", agent=agent, activities=[{"title": f"check p{named}"}])
    assert [p.title for p in ks.touched_by(db, task)] == ["Migrations", "Brainstorms"]  # named first, then by words

    ks.update_page(db, agent, page["Brainstorms"].id, how="only on request")
    asked = ks.finish_reminder(db, task)
    assert f"already updated p{page['Brainstorms'].id} Brainstorms" in asked and f"page #{named} Migrations" in asked
    assert "No page covers" not in asked and "Tokens" not in asked

    other = ps.create_task(db, "Rename the logo file", workspace="repo")
    assert "No page covers this yet" in ks.finish_reminder(db, other)
