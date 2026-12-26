#!/usr/bin/env python3
"""Ask the same questions in fresh Claude Code chats, with and without Lineo.

  run.py check                              one trivial question per side: only one must see Lineo
  run.py ask [--repeat 3] [--only A-resume] run the chats (resumes if interrupted)
  run.py report                             measures, plus the shuffled answers to grade blind

Every chat with Lineo starts from its own copy of the memory: nothing passes between chats or into the
real one. See the README for the setup. TEST_REPO, TEST_OUT and TEST_PYTHON change the default paths.
"""
import argparse
import csv
import json
import os
import random
import shutil
import socket
import statistics
import subprocess
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("TEST_REPO", f"{HERE}/lineo-pm")
OUT = os.environ.get("TEST_OUT", f"{HERE}/run")
PYTHON = os.environ.get("TEST_PYTHON", sys.executable)

SIDES = ("with", "without")
READ_ONLY = ["Read", "Grep", "Glob", "Bash(git log:*)", "Bash(git show:*)", "Bash(grep:*)", "Bash(ls:*)",
             "Bash(cat:*)", "Bash(head:*)", "Bash(sed -n:*)", "Bash(wc:*)"]
LINEO_READ_ONLY = ["mcp__lineo__open_item", "mcp__lineo__search", "mcp__lineo__my_status"]
MEASURES = ["tool_calls", "lineo_calls", "files_read", "input_tokens", "uncached_tokens", "output_tokens",
            "seconds", "cost_usd", "denied_calls"]
CRITERIA = [f"criterion_{i}" for i in range(1, 6)]


def questions() -> list[dict]:
    with open(f"{HERE}/questions.json") as f:
        return json.load(f)


def start_lineo(name: str):
    """A Lineo server on a free port, on a fresh copy of the memory."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    db = f"{OUT}/{name}.db"
    shutil.copy(f"{HERE}/lineo.db", db)
    server = subprocess.Popen([PYTHON, "-m", "uvicorn", "backend_main:app", "--port", str(port)],
                              cwd=f"{REPO}/backend", env={**os.environ, "DATABASE_URL": f"sqlite:///{db}"},
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(60):
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=1)
            return server, port, db
        except Exception:
            time.sleep(0.3)
    server.terminate()
    raise RuntimeError("Lineo doesn't start")


def chat(name: str, text: str, with_lineo: bool) -> dict | None:
    env = {k: v for k, v in os.environ.items() if not k.startswith(("CLAUDE", "LINEO"))}
    command = ["claude", "-p", text, "--output-format", "stream-json", "--verbose", "--setting-sources", "user",
               "--strict-mcp-config", "--max-budget-usd", "3", "--tools", "Read,Grep,Glob,Bash,ToolSearch",
               "--allowedTools", *READ_ONLY, *(LINEO_READ_ONLY if with_lineo else [])]
    server = db = None
    try:
        if with_lineo:
            server, port, db = start_lineo(name)
            url = f"http://127.0.0.1:{port}"
            with open(f"{REPO}/.claude/settings.json") as f:
                hooks = json.load(f)["hooks"]
            command += ["--settings", json.dumps({"env": {"LINEO_URL": url}, "hooks": hooks}),
                        "--mcp-config", json.dumps({"mcpServers": {"lineo": {"type": "http", "url": f"{url}/mcp"}}})]
        result = subprocess.run(command, cwd=REPO, env=env, capture_output=True, text=True, timeout=420,
                                stdin=subprocess.DEVNULL)
        with open(f"{OUT}/{name}.jsonl", "w") as f:
            f.write(result.stdout)
        if result.returncode:
            with open(f"{OUT}/{name}.err", "w") as f:
                f.write(result.stderr)
    except subprocess.TimeoutExpired:
        with open(f"{OUT}/{name}.err", "w") as f:
            f.write("timed out")
    finally:
        if server:
            server.terminate()
            server.wait()
            os.remove(db)
    measured = measure(name)
    print(name, "ok" if measured else "FAILED", flush=True)
    return measured


def measure(name: str) -> dict | None:
    """What a chat did and cost, or None if it is missing or failed."""
    try:
        with open(f"{OUT}/{name}.jsonl") as f:
            rows = [json.loads(line) for line in f if line.startswith("{")]
    except FileNotFoundError:
        return None
    end = next((r for r in rows if r.get("type") == "result"), None)
    if end is None or end.get("is_error"):
        return None
    init = next(r for r in rows if r.get("type") == "system" and r.get("subtype") == "init")
    calls = [b for r in rows if r.get("type") == "assistant" for b in r["message"]["content"]
             if b.get("type") == "tool_use"]
    usage = end["usage"]
    uncached = usage["input_tokens"] + usage.get("cache_creation_input_tokens", 0)
    return {
        "chat": name,
        "answer": end.get("result", ""),
        "model": init.get("model"),
        "mcp": init.get("mcp_servers"),
        "tool_calls": len(calls),
        "lineo_calls": sum("lineo" in c["name"] for c in calls),
        "files_read": len({c["input"].get("file_path") for c in calls if c["name"] == "Read"}),
        "input_tokens": uncached + usage.get("cache_read_input_tokens", 0),
        "uncached_tokens": uncached,
        "output_tokens": usage["output_tokens"],
        "seconds": round(end["duration_ms"] / 1000),
        "cost_usd": round(end.get("total_cost_usd", 0), 3),
        "denied_calls": len(end.get("permission_denials", [])),
    }


def report() -> None:
    done = []
    print(f"{'question':14}{'side':9}{'n':>3}" + "".join(f"{m:>17}" for m in MEASURES) + "   (medians)")
    for question in questions():
        for side in SIDES:
            names = sorted(f[:-6] for f in os.listdir(OUT)
                           if f.startswith(f"{question['id']}.{side}.") and f.endswith(".jsonl"))
            chats = [m for m in map(measure, names) if m]
            done += [(question["id"], m) for m in chats]
            if chats:
                failed = len(names) - len(chats)
                print(f"{question['id']:14}{side:9}{len(chats):>3}"
                      + "".join(f"{statistics.median(c[m] for c in chats):>17g}" for m in MEASURES)
                      + (f"   FAILED {failed}" if failed else ""))
    if not done:
        return

    random.Random(7).shuffle(done)
    key = {}
    with open(f"{OUT}/answers.md", "w") as f:
        for question in questions():
            f.write(f"# {question['id']}\n\n> {question['text']}\n\n")
            f.write("".join(f"{i}. {c}\n" for i, c in enumerate(question["criteria"], 1)) + "\n")
            for n, m in enumerate((m for q, m in done if q == question["id"]), 1):
                code = f"{question['id'][0]}{n}"
                key[code] = m["chat"]
                f.write(f"## {code}\n\n{m['answer']}\n\n---\n\n")
    with open(f"{OUT}/key.json", "w") as f:
        json.dump(key, f, indent=1)

    grid = f"{OUT}/grades.csv"
    if not os.path.exists(grid):
        with open(grid, "w") as f:
            csv.writer(f).writerows([["code", *CRITERIA], *([code, *[""] * 5] for code in key)])
    with open(grid) as f:
        grades = [row for row in csv.DictReader(f) if row[CRITERIA[0]] != ""]
    if grades:
        print("\ncriteria met (mean out of 5)")
        for question in questions():
            for side in SIDES:
                marks = [sum(int(row[c]) for c in CRITERIA) for row in grades
                         if key[row["code"]].startswith(f"{question['id']}.{side}.")]
                if marks:
                    print(f"{question['id']:14}{side:9}{statistics.mean(marks):.1f}  {marks}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["check", "ask", "report"])
    parser.add_argument("--repeat", type=int, default=3)
    parser.add_argument("--only", help="a question id")
    args = parser.parse_args()
    os.makedirs(OUT, exist_ok=True)
    if args.action == "report":
        return report()

    if args.action == "check":
        text = ("Without using tools: did you get a Lineo PROJECT MAP at the start of this chat? "
                "Answer only YES or NO.")
        jobs = [(f"check.{side}.1", text, side == "with") for side in SIDES]
    else:
        jobs = [(f"{q['id']}.{side}.{i}", q["text"], side == "with")
                for i in range(1, args.repeat + 1) for q in questions() for side in SIDES
                if args.only in (None, q["id"])]
        jobs = [job for job in jobs if not measure(job[0])]  # resume where it stopped
        random.shuffle(jobs)
    with ThreadPoolExecutor(3) as pool:
        results = list(pool.map(lambda job: chat(*job), jobs))
    if args.action == "check":
        for result in results:
            print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
