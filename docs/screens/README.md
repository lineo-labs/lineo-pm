# The screenshots of the docs

Everything in `docs/public/screens` and `steering.gif` comes from here, so it can be made again when the UI changes.

- **The screenshots** show a sample shop. `seed.py` writes a week of made-up work through the same hooks and MCP tools the agents use; `shots.mjs` takes each picture in the light and the dark theme.
- **`steering.gif`** is a real run: a Claude Code chat adds pay on delivery to a small sample shop, and `steer.mjs` writes to it from the task page. Only the waiting is cut.

In a page, `<Shot name="board" alt="…">caption</Shot>` shows a screenshot in the theme of the site, `<Clip src="…" />` an animation.

## Take the screenshots again

You need Chrome, Node.js, and Python with the backend's dependencies and Pillow. Use an empty database, never your own.

```bash
# 1. a separate Lineo with the sample shop
cd backend
export PYTHONPATH=. LINEO_TOKEN= DATABASE_URL=sqlite:////tmp/shop.db
python ../docs/screens/seed.py
python -m uvicorn backend_main:app --port 8021 &

# 2. the UI on it
cd ../frontend
VITE_API_PROXY_TARGET=http://localhost:8021 npx vite --port 5199 &

# 3. the pictures, within five minutes: after that the agent no longer looks active
cd ../docs/screens
npm install --no-save --no-package-lock playwright-core
LINEO_UI=http://localhost:5199 node shots.mjs out
python publish.py shots out
```

To add one, put it in `SHOTS` in `shots.mjs`.

## Film the steering again

With an empty Lineo running, connect a sample repository to it, start the film, then give the agent a task of a few steps:

```bash
LINEO_UI=http://localhost:5199 node steer.mjs frames
python publish.py steer frames
```

The film starts when the task appears and ends when it is done. The message it sends is at the top of `steer.mjs`.
