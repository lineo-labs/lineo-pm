# The README demo

[`demo.gif`](../public/demo.gif) shows one story: you work in a chat, you close it, and a new chat knows what comes next and why.

## What is real

- **The chats.** Two Claude Code chats (`claude-opus-5-6`, 26 December 2026) on a small sample shop, connected to a Lineo with an empty memory. The second one started from nothing but the code and what the first had left in Lineo.
- **The Lineo page.** `decisions.png` is a screenshot of the UI after the first chat.

The terminal is drawn, not recorded. The texts are cut to the sentences that matter, some steps and calls are left out, and the waiting is shorter.

The first request in full:

> We're reworking the checkout. Today: when a card is declined, retry the charge once and no more, because the bank blocks the card after three failed attempts. Next comes pay on delivery, and it goes before PayPal: a third of our customers don't have a card. Do only the retry now, with a test.

The start of the second answer in full:

> Next is **pay on delivery**. You put it ahead of PayPal because a third of your customers don't have a card. Card payment with a single retry is done, and no tasks are open on the board.

## What it doesn't show

It is not a comparison. We ran the same two chats without Lineo, and there the new chat also knew the next step: Claude Code had saved a note in its own memory. That memory is Claude Code's alone; what Lineo keeps is shared by every agent on the project, and you can see and correct it. For a with/without test, see [memory-test](../memory-test/README.md).

## Make it again

The scene is `stage.html`: open it in a browser to watch it. To record it you need Chrome, Node.js and Python with Pillow, and the fonts Inter and JetBrains Mono installed.

```bash
cd docs/demo
npm install --no-save --no-package-lock playwright-core
node record.mjs frames
python3 gif.py frames ../public/demo.gif
```

`CHROME=/path/to/chrome` picks another browser. To take the screenshot again, from a running Lineo:

```bash
LINEO_UI=http://localhost:5173 LINEO_WORKSPACE=shop node record.mjs decisions
```

`node record.mjs social` draws `social.html` into `docs/public/social-preview.png`, the image shown when the repository is shared. Upload it by hand on GitHub: *Settings → General → Social preview*.
