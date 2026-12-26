"""Joins the frames of record.mjs into a looping GIF: python3 gif.py frames ../public/demo.gif (needs Pillow)."""
import sys
from pathlib import Path

from PIL import Image

FRAME_MS = 50


def save(frames: list[Image.Image], times: list[int], path: str) -> None:
    """Write the frames, each shown for its milliseconds; equal ones in a row become one."""
    # one palette for the whole clip, taken from a few frames spread over it: colors don't flicker
    sample = frames[:: max(1, len(frames) // 12)]
    sheet = Image.new("RGB", (sample[0].width, sample[0].height * len(sample)))
    for i, frame in enumerate(sample):
        sheet.paste(frame, (0, i * frame.height))
    palette = sheet.quantize(256, method=Image.Quantize.MAXCOVERAGE, kmeans=3)

    kept, shown = [], []
    for frame, ms in zip(frames, times):
        flat = frame.quantize(palette=palette, dither=Image.Dither.NONE)
        if kept and flat.tobytes() == kept[-1].tobytes():
            shown[-1] += ms
        else:
            kept.append(flat)
            shown.append(ms)
    kept[0].save(path, save_all=True, append_images=kept[1:], duration=shown, loop=0, optimize=False, disposal=1)
    print(f"{path}: {len(kept)} frames, {sum(shown) / 1000:.1f} s, {Path(path).stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    images = [Image.open(p).convert("RGB") for p in sorted(Path(sys.argv[1]).glob("*.png"))]
    save(images, [FRAME_MS] * len(images), sys.argv[2])
