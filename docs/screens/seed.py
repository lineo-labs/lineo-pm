"""A week of work on a sample shop, for the screenshots of the docs: see README.md.

It goes through the same hooks and MCP tools the agents use, into the empty database at DATABASE_URL
(run it from backend/). `days_pass` moves everything written so far into the past.
"""
import asyncio
import re
from datetime import datetime, timedelta

from fastapi.testclient import TestClient
from mcp import Client
from sqlalchemy import DateTime

from backend_main import app
from src.db.database import engine
from src.db.models import Base
from src.mcp_server import mcp

SHOP = "/code/shop"


def days_pass(days: float) -> None:
    with engine.begin() as db:
        if db.dialect.name == "sqlite":
            db.exec_driver_sql("PRAGMA foreign_keys=OFF")
        for table in Base.metadata.sorted_tables:
            columns = [c for c in table.columns if isinstance(c.type, DateTime)]
            for row in db.execute(table.select()).mappings().all() if columns else []:
                moved = {c.name: row[c.name] - timedelta(days=days) for c in columns if row[c.name]}
                if moved:
                    db.execute(table.update().where(*(c == row[c.name] for c in table.primary_key)).values(moved))


class Chat:
    """A Claude Code session on the shop."""

    def __init__(self, api: TestClient, tools: Client, session: str, branch: str = "main"):
        self.api, self.tools, self.session, self.branch = api, tools, session, branch
        self.hook("SessionStart", source="startup", model="claude-opus-5-6")

    def hook(self, event: str, **payload) -> None:
        payload = {"session_id": self.session, "cwd": SHOP, "branch": self.branch, "hook_event_name": event, **payload}
        self.api.post(f"/api/agent-hooks/claude/{event}", json=payload).raise_for_status()

    def ask(self, prompt: str) -> None:
        self.hook("UserPromptSubmit", prompt=prompt)

    def say(self, words: str) -> None:
        now = datetime.utcnow().isoformat() + "Z"
        self.hook("PostToolUse", tool_name="Read", tool_input={"file_path": "shop/checkout.py"},
                  transcript=[{"kind": "text", "text": words, "ts": now, "uuid": f"{self.session}-{now}"}])

    def edit(self, *files: str) -> None:
        for file in files:
            self.hook("PostToolUse", tool_name="Edit", tool_input={"file_path": file})

    async def lineo(self, tool: str, **arguments) -> str:
        result = await self.tools.call_tool(tool, {"agent_key": self.session, **arguments})
        answer = "\n".join(block.text for block in result.content if getattr(block, "text", None))
        if result.is_error:
            raise RuntimeError(f"{tool}: {answer}")
        return answer

    async def work(self, title: str, description: str, steps: list[tuple[str, str]], **more) -> int:
        """A task done from start to end; `steps` are (title, result)."""
        answer = await self.lineo("start_task", title=title, description=description, force=True,
                                  activities=[{"title": step} for step, _ in steps], **more)
        task = int(re.search(r"TASK #(\d+)", answer)[1])
        await self.complete(steps)
        return task

    async def complete(self, steps: list[tuple[str, str]]) -> None:
        for _, result in steps:
            self.edit("shop/app.py")
            await self.lineo("complete_activity", activity_id=await self.current(), result=result)

    async def current(self) -> int:
        """The step in progress; the next free one is claimed if there is none."""
        found = re.search(r"#(\d+) [^\n]*in_progress", (await self.lineo("my_status")).split("Working on:")[-1])
        if found:
            return int(found[1])
        return int(re.search(r"#(\d+)", await self.lineo("claim_activity"))[1])

    async def plan(self, thread: int, *titles: str) -> None:
        await self.lineo("update_thread", thread_id=thread, planned=[{"title": t} for t in titles])


async def main() -> None:
    with TestClient(app) as api:
        async with Client(mcp) as tools:
            await story(api, tools)


async def story(api: TestClient, tools: Client) -> None:
    # ---- login, on no line of work
    chat = Chat(api, tools, "login")
    chat.ask("Add a login with email and password.")
    await chat.lineo("describe_project", about="Shop: a small online shop. FastAPI backend and React UI. Customers buy from the site, partners through the API.")
    await chat.work("Login with email and password", "Customers sign in to see their orders.", [
        ("Sign-in endpoint and session cookie", "POST /login sets an HTTP-only cookie, valid 30 days."),
        ("Login form", "The form shows one message for a wrong email or password."),
    ])
    await chat.lineo("update_page", title="Authentication", what="How customers and partners prove who they are.",
                     how="Customers sign in with email and password and get a session cookie. Partners send an API key.",
                     add=[{"kind": "decision", "text": "Session cookies for the site, not tokens: a cookie can be revoked at once, and the site is the only client."},
                          {"kind": "code", "text": "shop/auth.py: login(), current_customer()"}])
    await chat.lineo("finish_task", summary="Customers can sign in with email and password. The session lasts 30 days.")
    days_pass(2)

    # ---- a discussion becomes the public API
    chat = Chat(api, tools, "api-talk")
    chat.ask("/brainstorm how do we open our API to partners?")
    await chat.lineo("open_brainstorm", topic="opening the API to partners")
    chat.say("Two questions come first: **who** calls it and **what** they may do.\n\n- Resellers want to read orders and stock.\n- Nobody has asked to create orders yet.\n\nI'd start read-only, with one key per partner.")
    chat.ask("ok read-only. what about limits? some customers share the same proxy")
    chat.say("Then limits by IP address would punish everyone behind that proxy. A limit **per API key** counts each partner on its own, and we need the keys anyway.")
    chat.ask("good, per key. let's plan it")
    await chat.lineo("note_ideas", title="Opening the API to partners",
                     summary="We open a read-only API: orders first, then stock. Each partner gets a key, and limits count per key. How to charge for it is still open.",
                     notes=[{"kind": "decision", "text": "Start read-only: resellers only asked to read orders and stock."},
                            {"kind": "decision", "text": "Limits per API key, not per IP address: some customers share a proxy."},
                            {"kind": "idea", "text": "A usage page where partners see their own calls"},
                            {"kind": "idea", "text": "Webhooks instead of polling, once the first partners are in"},
                            {"kind": "question", "text": "Do partners pay for higher limits?"}])
    answer = await chat.lineo("start_thread", title="Public API for partners", brainstorm_id=int(re.search(r"BRAINSTORM #(\d+)", await chat.lineo("open_item", ref="b"))[1]),
                              goal="Partners read orders and stock by themselves, without slowing down the shop.")
    public_api = int(re.search(r"THREAD #(\d+)", answer)[1])
    chat.ask("start with the keys")
    await chat.work("API keys for partners", "One key per partner, shown once and stored hashed.", [
        ("Create and revoke keys", "Keys are stored as a hash; the full key is shown only once."),
        ("Check the key on every API call", "A missing or revoked key gets a 401."),
    ], thread_id=public_api)
    await chat.lineo("finish_task", summary="Partners have their own API key. It is shown once, and can be revoked.")
    days_pass(1.2)

    chat = Chat(api, tools, "orders")
    chat.ask("now the orders endpoint")
    await chat.work("Read-only orders endpoint", "Partners read their own orders, newest first.", [
        ("GET /api/orders with pages of 50", "Pages by cursor: page numbers skipped orders when new ones came in."),
        ("Partners see only their orders", "Filtered by the key; a test covers another partner's order."),
    ], thread_id=public_api)
    await chat.lineo("finish_task", summary="GET /api/orders returns a partner's own orders, 50 at a time, by cursor.")
    days_pass(1.3)

    # ---- the checkout, as in the demo of the README
    chat = Chat(api, tools, "checkout")
    chat.ask("We're reworking the checkout. When a card is declined, retry the charge once and no more: the bank blocks the card after three failed attempts. Next comes pay on delivery, before PayPal: a third of our customers don't have a card.")
    answer = await chat.lineo("start_thread", title="Checkout without lost orders", goal="Every customer can pay, with a card or without.")
    checkout = int(re.search(r"THREAD #(\d+)", answer)[1])
    await chat.work("Retry a declined card once", "The bank blocks a card after three failed attempts.", [
        ("Retry the charge once, with a test", "A second decline reaches the customer. All tests pass."),
    ], thread_id=checkout)
    chat.say("When a card is declined, checkout now retries the charge **once**. A second decline reaches the customer.")
    await chat.lineo("update_page", title="Checkout and payments", what="How an order gets paid. Cards work today; pay on delivery is next, then PayPal.",
                     how="checkout() charges the cart total through the CardGateway. If the card is declined it tries once more; a second decline reaches the customer.",
                     add=[{"kind": "decision", "text": "Retry a declined card once and no more, because the bank blocks the card after three failed attempts."},
                          {"kind": "decision", "text": "Pay on delivery comes before PayPal, because a third of the customers don't have a card."},
                          {"kind": "pitfall", "text": "The retry limit counts per checkout: a customer who submits twice can still reach the third failure."},
                          {"kind": "question", "text": "Is there a highest order value for pay on delivery?"},
                          {"kind": "code", "text": "shop/checkout.py: checkout(); shop/payments.py: CardGateway"}])
    await chat.plan(checkout, "Pay on delivery", "PayPal")
    await chat.lineo("update_thread", thread_id=checkout, summary="Cards work, with one retry. Attempts are not counted across checkouts yet.",
                     missing="Pay on delivery, then PayPal.", notes=[{"kind": "question", "text": "Is there a highest order value for pay on delivery?"}])
    await chat.lineo("finish_task", summary="A declined card is charged once more, then the customer sees the error.")
    days_pass(1)

    # ---- one blocked, one written by the human
    chat = Chat(api, tools, "photos")
    chat.ask("product photos load slowly, fix it")
    await chat.lineo("start_task", title="Faster product photos", description="The product page takes 4 seconds on a phone.", force=True,
                     activities=[{"title": "Find what is slow"}, {"title": "Choose the image service"}, {"title": "Serve smaller photos"}])
    await chat.complete([("", "The photos: 3 MB each, sent at full size.")])
    await chat.lineo("update_activity", activity_id=await chat.current(), status="blocked", note="Both services cost money: the human chooses.")
    await chat.lineo("send_message", body="I need your choice: a paid image service, or we resize the photos ourselves?")
    api.post("/api/tasks", json={"title": "Newsletter sign-up in the footer", "description": "One field, one button.", "workspace": "shop"}).raise_for_status()
    days_pass(0.12)

    # ---- now: the limits, in progress
    chat = Chat(api, tools, "limits", branch="api-limits")
    chat.ask("let's continue the public API: the limits")
    await chat.lineo("start_task", title="Rate limiting on the API", description="Each partner has its own limit, counted per API key.", thread_id=public_api, force=True,
                     activities=[{"title": t} for t in ("Count calls per key", "Answer 429 with Retry-After", "A different limit for each partner", "Tests with two keys", "Describe the limits in the docs")])
    chat.say("The map says limits go **per API key**, because customers share proxies. I'll count calls per key and minute.")
    days_pass(0.012)
    chat.hook("PostToolUse", tool_name="Bash", tool_input={"command": "pytest"})
    await chat.complete([("", "One counter per key and minute, in Redis."), ("", "Over the limit the API answers 429 and says when to try again.")])
    chat.say("Two steps done: calls are counted per key, and over the limit the API answers `429` with `Retry-After`. Now each partner gets its own limit.")
    await chat.plan(public_api, "Usage page for partners", "Stock endpoint")
    await chat.lineo("update_thread", thread_id=public_api, summary="Partners have keys and read their own orders. The limits are being built: per key, not per IP address, because customers share proxies.",
                     missing="Finish the limits, then the usage page and the stock endpoint.", notes=[{"kind": "decision", "text": "Limits per API key, not per IP address: some customers share a proxy."}])
    days_pass(0.001)
    chat.hook("PostToolUse", tool_name="Edit", tool_input={"file_path": "shop/limits.py"})


if __name__ == "__main__":
    asyncio.run(main())
