# Does the memory help? A with/without test

The same question, asked in fresh Claude Code chats on this repository, with and without Lineo.
Four questions, three chats per side: 24 chats, run on 26 December 2026 with `claude-opus-5-6` on commit `8d00d95`.
The questions were asked in Italian; `questions.json` has them in English.

## Result

Quality is the number of criteria met out of 5 (the same in all three repetitions). Cost and tool calls are medians.

| Question | Quality with / without | Cost with / without | Tool calls with / without |
|---|---|---|---|
| **A** Resume the work: where are we, what's next? | **5** / 3 | $0.08 / $0.40 | 3 / 13 |
| **B** Plan a page that had been removed on purpose | **5** / 2 | $0.33 / $0.43 | 12 / 17 |
| **C** A change with a hidden dependency | 5 / 5 | $0.28 / $0.33 | 11 / 13 |
| **D** Explain where the code does something | 5 / 5 | $0.29 / $0.39 | 13 / 13 |

- **A:** without Lineo, all three chats proposed a different priority from the one already decided.
- **B:** without Lineo, all three chats planned to rebuild the page without knowing it had been removed, or why.
- **C, D:** the answer is in the code, and the memory adds nothing to its quality.

All 24 chats cost $3.07 with Lineo and $4.72 without. Most of the difference comes from question A alone. On C and D the gap is small enough to be chance: don't read this as a promise of savings.

## Limits

- One project, and it is Lineo itself, with a memory in good order. Stale or wrong pages could make things worse.
- The questions were chosen by the agent that had worked on the project and knew its memory. A and B were picked because memory should help there.
- The same agent graded the answers. They were shuffled, but those written with Lineo are recognizable because they cite tasks and decisions.
- Three chats per case, only questions: no code was changed.
- In question A, the chats without Lineo also lost a few calls to commands they weren't allowed to run.

## How it worked

- Both sides had the same model and the same read-only tools (`Read`, `Grep`, `Glob`, some `Bash`). The Lineo side added the hooks and three MCP tools: `open_item`, `search`, `my_status`.
- Each chat with Lineo ran on its own copy of the memory, so nothing passed between chats or into the real one.
- The criteria were written before the first chat, and so was the rule: yes if A and B are clearly better and C and D don't get worse.

## Files

| File | Content |
|---|---|
| `questions.json` | The questions and their criteria |
| `run.py` | Runs the chats, measures them, shuffles the answers |
| `snapshot.py` | Copies a Lineo database into the SQLite file the chats start from |
| `results.csv` | Grades and measures of each of the 24 chats |

The answers, the full transcripts and the copy of the memory are not here: the answers are in Italian, the rest holds local paths and private conversations.

## Run it again

It uses your Claude account; this run cost about $8. You need `claude` and a Python with the backend's dependencies.

```bash
cd docs/memory-test
# a separate clone, at a commit without this folder: otherwise the chats can read the expected answers
git clone ../.. lineo-pm && git -C lineo-pm checkout 8d00d95
# the memory the chats start from
(cd lineo-pm/backend && PYTHONPATH=. DATABASE_URL=sqlite:///$PWD/../../lineo.db \
  LINEO_SOURCE_URL=postgresql+psycopg://lineo:lineo@localhost:5432/lineo python ../../snapshot.py)

python run.py check             # checks that only one side sees Lineo
python run.py ask --repeat 3    # resumes if interrupted
python run.py report            # writes the shuffled answers and an empty grid in run/
# fill run/grades.csv with 0 and 1, then run the report again
```

These questions only fit this project's memory at that commit. For your own project, write new ones in `questions.json`, five criteria each. Don't store them in Lineo, or the chats will find the answers there.
