"""Puts what shots.mjs and steer.mjs took into docs/public (needs Pillow): see README.md.

  publish.py shots out       screenshots as WebP, and their sizes for the Shot component
  publish.py steer frames    the film as a GIF, with the waiting cut
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageChops

HERE = Path(__file__).resolve().parent
PUBLIC = HERE.parent / "public"
sys.path.insert(0, str(HERE.parent / "demo"))

SCALE = 1.25  # of steer.mjs
NEWS_MS, STILL_MS, END_MS = 2400, 400, 5000  # how long a new step stays, a still picture, the last one


def shots(source: Path) -> None:
    folder = PUBLIC / "screens"
    folder.mkdir(exist_ok=True)
    sizes = {}
    for path in sorted(source.glob("*.png")):
        image = Image.open(path).convert("RGB")
        image.save(folder / f"{path.stem}.webp", quality=88, method=6)
        sizes[path.stem.rsplit("-", 1)[0]] = [image.width // 2, image.height // 2]  # taken at double density
    with open(HERE.parent / "components" / "screens.json", "w") as f:
        json.dump(sizes, f, indent=2)
        f.write("\n")


def steer(source: Path) -> None:
    from gif import save

    paths = sorted(source.glob("*.png"))
    starts = [int(p.stem) for p in paths]
    frames, times, still, limit, last = [], [], 0, STILL_MS, None
    for path, start, end in zip(paths, starts, starts[1:] + [starts[-1] + END_MS]):
        frame = Image.open(path).convert("RGB").crop((0, 0, int(570 * SCALE), int(752 * SCALE)))
        words = frame.crop((int(90 * SCALE), 0, *frame.size))  # without the dot that pulses
        changed = ImageChops.difference(words, last).convert("L").point(lambda v: v > 40 and 255).histogram()[255] if last else 0
        if changed > 8000:  # a step moved: time to read it
            still, limit = 0, NEWS_MS
        elif changed > 0 and still < limit:  # typing
            still = 0
        else:
            still += end - start
            limit = limit if still <= limit else STILL_MS
        last = words
        if still <= limit or path is paths[-1]:
            frames.append(frame)
            times.append(end - start)
    save(frames, times, str(PUBLIC / "steering.gif"))


if __name__ == "__main__":
    {"shots": shots, "steer": steer}[sys.argv[1]](Path(sys.argv[2]))
