"""Pictures of the mountain (Figure 1), for build.sh.

Lossless WebP with few colours: thin lines on white stay sharp and small.
Usage: pictures.py BUILD_DIR OUT_DIR
"""

import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

WIDTH = 1100
WHITE, NAVY, BLUE, ORANGE = (
    np.array(c) for c in ((255, 255, 255), (0, 35, 125), (43, 92, 199), (255, 101, 47))
)
# Each line colour, and its softer steps towards the white around it
PALETTE = np.array(
    [WHITE]
    + [WHITE + (c - WHITE) * share for c in (NAVY, BLUE, ORANGE) for share in (1, 0.65, 0.3)]
).round().astype(np.int32)


def drawn_box(image):
    drawn = np.asarray(image.convert("L")) < 250
    rows, columns = np.where(drawn.any(1))[0], np.where(drawn.any(0))[0]
    return columns[0], rows[0], columns[-1] + 1, rows[-1] + 1


def save(job):
    page, file = job
    pixels = np.asarray(page).astype(np.int32)
    distance = ((pixels[:, :, None, :] - PALETTE) ** 2).sum(-1)
    page = Image.fromarray(PALETTE[distance.argmin(-1)].astype(np.uint8))
    page.save(file, lossless=True, quality=100, method=6)


def main(build, out):
    pages = [Image.open(build / f"mountain-{i:02d}.png").convert("RGB") for i in range(36)]
    boxes = np.array([drawn_box(page) for page in pages])
    # One frame around all of them, so that the mountain turns in place
    frame = (*boxes[:, :2].min(0).tolist(), *boxes[:, 2:].max(0).tolist())
    height = round(WIDTH * (frame[3] - frame[1]) / (frame[2] - frame[0]))
    jobs = [
        (page.crop(frame).resize((WIDTH, height), Image.LANCZOS), out / f"mountain-{i:02d}.webp")
        for i, page in enumerate(pages)
    ]
    with ProcessPoolExecutor(4) as pool:
        list(pool.map(save, jobs))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
