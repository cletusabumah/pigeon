"""Prepares the two public collections of handwritten scoresheets for train.py.

usage: python public-sheets.py hcs folder-with-photos train.jsonl sheets    (then: node cut-boxes.mjs sheets data/hcs)
       python public-sheets.py hscs folder-with-parquet-files data/hscs

HCS (Eicher, Farmer, Li and Majid): sheets from tournaments in the USA. This puts what someone
typed for each box next to the photo of the sheet, the way cut-boxes.mjs wants it, with the
corrections from hcs-corrections.json (sheet, number of the box, what it says).

HSCS (Benjamin Kostka): games copied by hand onto a German form with a cell for every character.
The app cannot read such a form, so its boxes are cut out here. German has other letters for the
pieces. Those cells are left out, because the rest ("f3", "xd5") is written as in English.
"""
import json
import random
import re
import sys
from pathlib import Path

import cv2
import numpy as np

from boxes import STRIP, TALL

# --- HCS


def hcs(photos, labels, out):
    sheets = {}
    for line in filter(str.strip, Path(labels).read_text(encoding="utf8").splitlines()):
        # {"text": "001_0_2_black.png e6"}: game 1, first sheet, Black's second move
        found = re.match(r"(\d+_\d+)_(\d+)_(white|black)\.png ?(.*)", json.loads(line)["text"])
        if found:
            sheet, number, side, move = found.groups()
            sheets.setdefault(sheet, {})[int(number) * 2 - (side == "white")] = move.replace(" ", "")
    corrections = json.loads(Path(__file__).with_name("hcs-corrections.json").read_text())
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    count = 0
    for sheet, moves in sheets.items():
        moves |= {int(number): move for number, move in corrections.get(sheet, {}).items()}
        photo = Path(photos) / f"{sheet}.png"
        if photo.exists():
            (out / photo.name).symlink_to(photo.resolve())
            last = max(n for n, move in moves.items() if move)
            (out / f"{sheet}.txt").write_text(" ".join(moves.get(n) or "?" for n in range(1, last + 1)))
            count += 1
    print(count, "sheets")


# --- HSCS. All sizes are for a form that is flattened to 1200 x 1784 pixels.

WIDE, HIGH = 1200, 1784
MARKS = {2: (30, 30), 3: (WIDE - 30, 30), 1: (30, HIGH - 30), 0: (WIDE - 30, HIGH - 30)}  # middles of the corner marks
CELL, ROW = 45.8, 48.0  # width and height of a cell; five cells make a box
HEADER = 89  # cells above the moves on the first page
PAGES = {  # top of the first row, distance and number of the rows, left ends of White's and Black's boxes
    "1": (508, 55.84, 20, [(110, 347), (643, 880.5)]),
    "2": (158, 56.12, 25, [(110.5, 349), (647, 886)]),
}


def find_marks(gray):
    """The middles of the four corner marks. Looks at several sizes, because blur or shadows hide them."""
    codes = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_5X5_100)
    patient = cv2.aruco.DetectorParameters()
    patient.errorCorrectionRate, patient.polygonalApproxAccuracyRate = 0.9, 0.06
    patient.adaptiveThreshWinSizeMax, patient.adaptiveThreshWinSizeStep = 53, 6
    found = {}
    for scale in (1, 0.5, 0.35):
        small = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        for picture in (small, cv2.createCLAHE(3, (8, 8)).apply(small)):
            corners, numbers, _ = cv2.aruco.ArucoDetector(codes, patient).detectMarkers(picture)
            for corner, number in zip(corners, [] if numbers is None else numbers.ravel()):
                if number in MARKS:
                    found.setdefault(int(number), corner[0].mean(0) / scale)
            if len(found) == 4:
                return found
    return None


def flatten(png):
    gray = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_REDUCED_GRAYSCALE_2)
    scale = 2600 / max(gray.shape)
    if scale < 1:
        gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    marks = find_marks(gray)
    if not marks:
        return None
    turn = cv2.getPerspectiveTransform(np.float32([marks[n] for n in MARKS]), np.float32(list(MARKS.values())))
    return cv2.warpPerspective(gray, turn, (WIDE, HIGH), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)


def find_boxes(form, page):
    """The left and top end of every box, in the order of the moves. The printed lines are a few pixels off on every sheet."""
    top, pitch, rows, blocks = PAGES[page]
    dark = np.clip(cv2.GaussianBlur(form, (0, 0), 12).astype(np.float32) - form, 0, 60)
    down = dark[int(top):int(top + pitch * rows)].mean(0)

    def best(line, places, reach):
        return max(range(-reach, reach + 1), key=lambda k: sum(line[int(round(p + k))] for p in places))

    for block in blocks:
        lefts = [x + best(down, x + CELL * np.arange(6), 7) for x in block]
        across = dark[:, int(lefts[0]) + 3:int(lefts[1] + 5 * CELL) - 3].mean(1)
        tops = top + pitch * np.arange(rows)
        off = np.array([best(across, (y, y + ROW), 8) for y in tops])
        tops = tops + np.polyval(np.polyfit(np.arange(rows), off, 2, w=1 / (1 + abs(off - np.median(off)))), np.arange(rows))
        for y in tops:
            yield from ((x, y) for x in lefts)


def cut(form, left, top, cells):
    """As in cutBox(): some of the rows above and below, and a little lower than the lines."""
    size = (int(round(cells * CELL + 5)), int(round(ROW * (1 + 2 * STRIP))))
    move = np.float32([[1, 0, 2 - left], [0, 1, -(top + ROW * (0.1 - STRIP))]])
    return cv2.warpAffine(form, move, size, flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def close_up(box, cells):
    """Without the lines between the cells and most of the space around them, so that it looks like ordinary writing."""
    box = box.astype(np.float32)
    first, last = int(ROW * (STRIP - 0.1)) + 3, int(ROW * (1 + STRIP - 0.1)) - 2
    lines = [int(round(k * CELL)) for k in range(1, cells)]
    for x in lines:
        a, b = x - 4, min(box.shape[1] - 1, x + 4)
        for y in range(first, last):
            box[y, a:b + 1] = np.linspace(box[y, a], box[y, b], b - a + 1)
    empty = (box[first:last] < np.percentile(box, 80) * 0.8).sum(0) <= 1
    keep = np.ones(box.shape[1], bool)
    for x in lines:
        a = b = x
        while a > max(3, x - 17) and empty[a]:
            a -= 1
        while b < min(box.shape[1] - 4, x + 17) and empty[b]:
            b += 1
        gone = int(max(0, b - a - random.randint(2, 9)) * random.uniform(0.6, 1))
        start = a + 1 + random.randint(0, max(0, b - a - 1 - gone))
        keep[start:start + gone] = False
    return box[:, keep]


def in_english(text):
    """How many cells to leave out at the front, and what the others say. None if that is unclear."""
    text = re.sub(r"[+#!?]", "", text).rstrip()
    if re.fullmatch(r"|[a-h](x?[a-h])?[1-8]|K[a-h]?x?[a-h][1-8]|O-O(-O)?", text):
        return 0, text
    if re.fullmatch(r"[SLTD][a-h]?[1-8]?x?[a-h][1-8]", text):
        return 1, text[1:]
    return None


def hscs(folder, out):
    import pyarrow.parquet as parquet

    random.seed(5)
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    index, offset = [], 0

    def keep(box, *about):
        nonlocal offset
        size = (max(24, round(box.shape[1] * TALL / box.shape[0])), TALL)
        box = np.clip(cv2.resize(np.float32(box), size, interpolation=cv2.INTER_AREA), 0, 255).astype(np.uint8)
        file.write(box.tobytes())
        index.append((offset, box.shape[1], *about))
        offset += box.size

    with open(out / "boxes.bin", "wb") as file:
        for part in sorted(Path(folder).glob("*.parquet")):
            for rows in parquet.ParquetFile(part).iter_batches(4):
                for sheet in rows.to_pylist():
                    name = Path(sheet["image"]["path"]).stem  # 118_1: game 118, first page
                    form = flatten(sheet["image"]["bytes"])
                    if form is None:
                        print(name, "has no corner marks")
                        continue
                    cells = [c or " " for c in sheet["labels"]][HEADER if name[-1] == "1" else 0:]
                    texts = ["".join(cells[i:i + 5]) for i in range(0, len(cells), 5)]
                    for number, (text, (left, top)) in enumerate(zip(texts, find_boxes(form, name[-1]))):
                        known = in_english(text)
                        if not known or not known[1] and random.random() > 0.02:  # a few empty boxes are enough
                            continue
                        skip, text = known
                        box = cut(form, left + skip * CELL, top, 5 - skip)
                        keep(box, text, name, number)
                        if text:
                            keep(close_up(box, 5 - skip), text, name, number)
    json.dump(index, open(out / "boxes.json", "w"))
    print(len(index), "boxes")


if __name__ == "__main__":
    {"hcs": hcs, "hscs": hscs}[sys.argv[1]](*sys.argv[2:])
