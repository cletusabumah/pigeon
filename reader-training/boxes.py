"""Draws practice boxes: chess moves and printed move numbers, looking the way they do when the
app cuts them out of a photographed scoresheet (cutBox() in frontend/src/scan/findTable.js).

usage: python boxes.py preview.png    (to look at some)
"""
import random
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

DATA = Path(__file__).parent / "data"
LETTERS = "KQRBNabcdefgh123456789xO-="  # as in frontend/src/scan/ink.js
TALL = 48  # height of a finished box
STRIP = 0.22  # share of the box's height that is shown above and below it, as in cutBox()

# Boxes are drawn at twice the size and then made smaller.
ZOOM = 2
HEIGHT = TALL * ZOOM
ROW = HEIGHT / (1 + 2 * STRIP)  # height of a row of the table
TOP, BOTTOM = STRIP * ROW, STRIP * ROW + ROW

uniform, gauss, choice, chance = random.uniform, random.gauss, random.choice, random.random


def _load():
    packed = np.load(DATA / "letters.npz")
    letters = {}
    for name in packed.files:
        if not name.endswith("_sizes"):
            continue
        code = name[: -len("_sizes")]
        sizes = packed[name].astype(int)
        areas = sizes.prod(1)
        pixels = np.unpackbits(packed[f"{code}_pixels"])[: areas.sum()] * 255
        parts = np.split(pixels, np.cumsum(areas)[:-1])
        letters[chr(int(code))] = [part.reshape(size) for part, size in zip(parts, sizes)]
    return letters, sorted(DATA.glob("fonts/hand/*.ttf")), sorted(DATA.glob("fonts/print/*.ttf"))


HANDWRITTEN, HAND_FONTS, PRINT_FONTS = _load()
_fonts = {}


def font_of_size(path, size):
    key = (path, size // 2 * 2)
    if key not in _fonts:
        if len(_fonts) > 3000:
            _fonts.clear()
        _fonts[key] = ImageFont.truetype(str(path), key[1])
    return _fonts[key]


def typeset(text, path, size):
    left, top, right, bottom = font_of_size(path, size).getbbox(text)
    picture = Image.new("L", (max(1, right - left) + 4, max(1, bottom - top) + 4))
    ImageDraw.Draw(picture).text((2 - left, 2 - top), text, font=font_of_size(path, size), fill=255)
    return np.array(picture)


def random_move():
    """Something a player might write. Not a real move, so that the reader learns no chess."""
    file, rank, piece = choice("abcdefgh"), choice("12345678"), choice("KQRBN")
    square = file + rank
    text = random.choices(
        [
            square,
            piece + square,
            f"{piece}x{square}",
            f"{choice('abcdefgh')}x{square}",
            choice(["O-O"] * 4 + ["O-O-O"]),
            choice("RNBQ") + choice(["{}", "{}", "({})"]).format(choice("abcdefgh12345678")) + choice(["", "x"]) + square,
            choice("abcdefgh") + file + choice([rank, ""]),
            f"{piece}x{choice('QRBNabcdefgh')}",
            file + choice("18") + choice(["", "="]) + choice("QRNB"),
        ],
        [33, 33, 13, 6, 5, 4, 3, 2, 1],
    )[0]
    return text + random.choices(["", "+", "#"], [90, 9, 1])[0]


class Writer:
    """One person's handwriting: what stays the same from letter to letter."""

    def __init__(self):
        self.font = choice(HAND_FONTS) if chance() < 0.38 else None  # otherwise real letters, from EMNIST
        self.height = ROW * np.exp(random.triangular(np.log(0.38), np.log(1.2), np.log(0.78)))
        self.gap = choice([uniform(-0.06, 0.12), uniform(0, 0.3), uniform(0.15, 0.75)])
        self.slant = gauss(0.08, 0.16)
        self.wobble = uniform(0, 0.07)
        self.turn = uniform(0, 7)
        self.pen = uniform(1.6, 5.2)
        self.wide = uniform(0.75, 1.35)
        self.small = uniform(0.55, 0.95)  # height of an a or c compared with a capital
        self.uphill = gauss(0, 0.03)
        self.crosses_7 = chance() < 0.3
        self.flags_1 = chance() < 0.2
        self.digits = uniform(0.85, 1.1)
        self.thin_pen()

    def thin_pen(self):
        self.pen = min(self.pen, max(1.6, self.height * 0.13))

    def character(self, c):
        """The character as a picture (255 is ink), and how far it reaches below the line."""
        tall = self.height * uniform(0.9, 1.1)
        below = 0
        if c in "-=+#":
            return self.sign(c), -self.height * uniform(0, 0.35)
        if c in "()":
            return self.bracket(c), self.height * uniform(0, 0.2)
        if c in "acex":
            tall *= self.small * uniform(0.92, 1.08)
        elif c == "g":
            tall *= uniform(0.85, 1.15)
            below = tall * choice([0, uniform(0.2, 0.45)])
        elif c.isdigit():
            tall *= self.digits
        elif c == "O":
            tall *= uniform(0.6, 1)
        return (self.from_font if self.font else self.from_letters)(c, tall), below

    def sign(self, c):
        size = max(6, int(self.height * uniform(0.35, 0.8)))
        picture = np.zeros((size + 8, size + 8), np.uint8)
        middle, thick = size // 2 + 4, max(1, round(self.pen))
        shake = lambda: random.randint(-2, 2)
        across = {"-": [0], "+": [0], "=": [-size // 5, size // 5], "#": [-size // 6, size // 6]}[c]
        down = {"-": [], "=": [], "+": [0], "#": across}[c]
        for y in across:
            cv2.line(picture, (4, middle + y + shake()), (size + 4, middle + y + shake()), 255, thick, cv2.LINE_AA)
        for x in down:
            cv2.line(picture, (middle + x + shake(), 4), (middle + x + shake(), size + 4), 255, thick, cv2.LINE_AA)
        return picture

    def bracket(self, c):
        high, wide = int(self.height * uniform(0.9, 1.3)), int(self.height * uniform(0.2, 0.4)) + 2
        picture = np.zeros((high + 8, wide + 8), np.uint8)
        middle, start = ((wide + 4, high // 2 + 4), 110) if c == "(" else ((4, high // 2 + 4), -70)
        cv2.ellipse(picture, middle, (wide, high // 2), 0, start, start + 140, 255, max(1, round(self.pen)), cv2.LINE_AA)
        return picture

    def from_font(self, c, tall):
        picture = typeset(c, self.font, int(tall * 1.5) + 4)
        scale = tall / picture.shape[0]
        if c in "acexg":
            scale = min(scale, 1.2)
        size = (max(2, int(picture.shape[1] * scale * self.wide)), max(2, int(picture.shape[0] * scale)))
        picture = cv2.resize(picture, size, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
        if self.pen > 3.4 and chance() < 0.7:
            picture = cv2.dilate(picture, np.ones((2, 2), np.uint8))
        return picture

    def from_letters(self, c, tall):
        line = choice(HANDWRITTEN[c])
        shape = line.shape[1] / line.shape[0] * self.wide * uniform(0.88, 1.14)
        if c != "1":
            shape = min(max(shape, 0.28), 1.5)
        high, wide = max(6, int(tall)), max(3, int(tall * shape))
        thick = max(1, round(self.pen * uniform(0.85, 1.15) * line.shape[0] / high))
        edge = thick + 2
        line = cv2.copyMakeBorder(line, edge, edge, edge, edge, cv2.BORDER_CONSTANT, value=0)
        if c == "7" and self.crosses_7:
            y, x, reach = line.shape[0] // 2 + random.randint(-6, 6), line.shape[1] // 2, line.shape[1] // 3
            cv2.line(line, (x - reach, y + random.randint(-3, 3)), (x + reach, y + random.randint(-3, 3)), 255, 1)
        if c == "1" and self.flags_1:
            x = line.shape[1] // 2
            cv2.line(line, (max(0, x - random.randint(12, 22)), edge + random.randint(12, 28)), (x, edge + 1), 255, 1)
            wide = max(wide, int(tall * 0.4))
        line = cv2.dilate(line, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (thick, thick)))
        around = int(self.pen / 2 + 3)
        line = cv2.resize(line, (wide + 2 * around, high + 2 * around), interpolation=cv2.INTER_AREA)
        return np.minimum(255, line.astype(np.int32) * 13 // 10).astype(np.uint8)

    def write(self, text):
        """The whole word as a picture, and the height in it of the line it stands on."""
        parts = [self.character(c) for c in text]
        line = int(self.height * 1.75) + 8
        wide = sum(p.shape[1] for p, _ in parts) + self.height * (abs(self.gap) + 0.35) * len(parts) + 40
        word = np.zeros((int(self.height * 2.6) + 20, int(wide)), np.uint8)
        x = 12.0
        for picture, below in parts:
            picture = self.lean(picture)
            if picture is None:
                continue
            y = int(line - picture.shape[0] + below + gauss(0, 1) * self.wobble * self.height)
            stamp(word, picture, int(x), max(0, min(word.shape[0] - picture.shape[0], y)))
            x += max(2, picture.shape[1] + self.gap * self.height * uniform(0.6, 1.4))
        inked = np.flatnonzero(word.max(0) > 40)
        if len(inked):
            word = word[:, max(0, inked[0] - 2):inked[-1] + 3]
        return word, line

    def lean(self, picture):
        high, wide = picture.shape
        around = int(high * 0.35) + 2
        slanted = np.float32([[1, -self.slant + gauss(0, 0.05), 0], [0, 1, 0], [0, 0, 1]])
        turned = np.vstack([cv2.getRotationMatrix2D((wide / 2, high / 2), gauss(0, self.turn * 0.5), 1), [0, 0, 1]])
        move = slanted @ turned
        move[:2, 2] += around + max(0, self.slant) * high * 0.5, 2
        picture = cv2.warpAffine(picture, move[:2], (wide + 2 * around, high + 6))
        inked = np.flatnonzero(picture.max(0) > 40)
        return picture[:, inked[0]:inked[-1] + 1] if len(inked) else None


def stamp(canvas, picture, x, y):
    high, wide = picture.shape
    x0, y0, x1, y1 = max(0, x), max(0, y), min(canvas.shape[1], x + wide), min(canvas.shape[0], y + high)
    if x1 > x0 and y1 > y0:
        part = canvas[y0:y1, x0:x1]
        np.maximum(part, picture[y0 - y:y1 - y, x0 - x:x1 - x], out=part)


def printed_lines(wide, chances=(0.95, 0.85)):
    lines = np.zeros((HEIGHT, wide), np.uint8)
    slope = gauss(0, 0.012) * wide
    for y in (TOP, BOTTOM):
        if chance() < chances[0]:
            y += gauss(0, 1.2)
            cv2.line(lines, (0, int(y - slope / 2)), (wide, int(y + slope / 2)), random.randint(110, 255), choice([1, 2, 2, 3, 3, 4, 5]), cv2.LINE_AA)
    for x in (0.02 * wide, 0.98 * wide):
        if chance() < chances[1]:
            x += gauss(0, 0.012 * wide)
            cv2.line(lines, (int(x + gauss(0, 0.7)), 0), (int(x + gauss(0, 0.7)), HEIGHT), random.randint(110, 255), choice([1, 2, 3, 3, 4]), cv2.LINE_AA)
    return lines


def smooth_noise(wide, rows, columns):
    return cv2.resize(np.random.rand(rows, columns).astype(np.float32), (wide, HEIGHT), interpolation=cv2.INTER_LINEAR)


def photograph(dark, paper, size, first=0, last=HEIGHT):
    """dark: how much of the light each pixel swallows. Rows first to last end up in the picture."""
    picture = (paper * (1 - np.clip(dark, 0, 0.95))).astype(np.float32)[first:last]
    picture = cv2.resize(picture, size, interpolation=cv2.INTER_AREA if size[0] < picture.shape[1] else cv2.INTER_LINEAR)
    if chance() < 0.4:
        picture = cv2.GaussianBlur(picture, (0, 0), uniform(0.3, 1))
    picture += np.random.normal(0, uniform(0, 5), picture.shape)
    return np.clip(picture, 0, 255).astype(np.uint8)


def move_box(width):
    """A box with a handwritten move: the picture, and what it says (without +, # and brackets)."""
    wide = width * ZOOM
    writer = Writer()
    text = random_move() if chance() > 0.05 else ""
    ink = np.zeros((HEIGHT, wide), np.uint8)
    if text:
        for _ in range(4):  # squeeze it in, as people do
            word, line = writer.write(text)
            if word.shape[1] <= wide * 1.02:
                break
            writer.height *= min(0.93, wide / word.shape[1])
            writer.gap *= 0.6
            writer.thin_pen()
        x = int(choice([uniform(0, 0.35), uniform(0, 1)]) * max(0, wide - word.shape[1]))
        spare = ROW - writer.height
        foot = BOTTOM - spare * choice([0, 0.5, uniform(0, 0.8)]) + gauss(0, ROW * 0.09)
        if abs(writer.uphill) > 0.01:
            tilt = np.float32([[1, 0, 0], [writer.uphill, 1, -writer.uphill * word.shape[1] / 2]])
            word = cv2.warpAffine(word, tilt, word.shape[::-1])
        if chance() < 0.03:  # something crossed out in front of it
            size = int(writer.height)
            scrawl = [[random.randint(0, size) + max(0, x - int(size * 1.2)), random.randint(int(TOP), int(BOTTOM))] for _ in range(random.randint(6, 14))]
            cv2.polylines(ink, [np.array(scrawl)], False, 255, max(1, int(writer.pen)), cv2.LINE_AA)
        stamp(ink, word, x, int(foot - line))
    for side in (-1, 1):  # the moves above and below show at the edges
        if chance() < 0.72:
            word, line = writer.write(random_move())
            x = int(uniform(-0.05, 0.6) * max(1, wide - word.shape[1] * 0.6))
            foot = BOTTOM + side * ROW + gauss(0, ROW * 0.12) - (ROW - writer.height) * uniform(0, 0.6)
            stamp(ink, word, x, int(foot - line))
    if chance() < 0.12:  # and sometimes the one from the box beside it
        word, line = writer.write(random_move())
        x = wide - uniform(0, 0.18) * wide if chance() < 0.5 else uniform(0, 0.12) * wide - word.shape[1]
        stamp(ink, word, int(x), int(BOTTOM - line - (ROW - writer.height) * 0.4))

    pressure = 0.75 + 0.35 * smooth_noise(wide, 4, 10) if writer.font is None or chance() < 0.5 else 1
    strength = choice([uniform(0.2, 0.45), uniform(0.35, 0.9)])
    dark = np.maximum(ink / 255 * strength * pressure, printed_lines(wide) / 255 * uniform(0.35, 0.85))
    paper = uniform(120, 240) * (1 + (smooth_noise(wide, 2, 3) - 0.5) * uniform(0, 0.22))
    if chance() < 0.12:
        paper[:, : int(uniform(0.02, 0.12) * wide)] *= uniform(0.8, 0.95)
    return photograph(dark, paper, (width, TALL)), text.translate(str.maketrans("", "", "+#()"))


def number_box(width):
    """A box with a printed move number, cut out more tightly, as sheetReader.js does."""
    wide = width * ZOOM
    text = str(choice([random.randint(1, 9), random.randint(10, 60), random.randint(1, 99)]))
    font, size = choice(PRINT_FONTS), int(ROW * uniform(0.32, 0.85))
    digits = typeset(text, font, size)
    while digits.shape[1] - 4 > wide * 0.9:
        size = int(size * 0.85)
        digits = typeset(text, font, size)
    if chance() < 0.4:
        digits = cv2.dilate(digits, np.ones((random.randint(1, 3), random.randint(1, 3)), np.uint8))
    ink = np.zeros((HEIGHT, wide), np.uint8)
    y = (TOP + BOTTOM) / 2 - digits.shape[0] / 2 + gauss(0, ROW * 0.07)
    stamp(ink, digits, int(chance() * (wide - digits.shape[1])), int(y))
    if chance() < 0.5:  # without a line in between, White's move begins right after it
        writer = Writer()
        word, line = writer.write(random_move())
        stamp(ink, word, int(wide * uniform(0.85, 1.05)), int(BOTTOM - line))
    dark = np.maximum(ink / 255 * uniform(0.3, 0.9), printed_lines(wide, (0.95, 0.6)) / 255 * uniform(0.35, 0.85))
    paper = np.full((HEIGHT, wide), uniform(110, 235), np.float32)
    if chance() < 0.4:  # some sheets shade this column
        paper[:, : int(wide * uniform(0.6, 1))] *= uniform(0.75, 0.95)
    strip = STRIP if chance() < 0.2 else uniform(-0.05, 0.15)
    first, last = max(0, int(TOP - strip * ROW)), min(HEIGHT, int(BOTTOM + strip * ROW))
    size = (max(24, int(width * HEIGHT / (last - first))), TALL)
    return photograph(dark, paper, size, first, last), text.replace("0", "O")


if __name__ == "__main__":
    random.seed(1)
    np.random.seed(1)
    frame = lambda box: cv2.copyMakeBorder(box, 2, 2, 2, 2, cv2.BORDER_CONSTANT, value=255)
    rows = [np.hstack([frame(move_box(168)[0]) for _ in range(6)]) for _ in range(20)]
    for _ in range(3):
        numbers = np.hstack([frame(number_box(random.randint(30, 80))[0]) for _ in range(40)])
        rows.append(numbers[:, : rows[0].shape[1]])
    cv2.imwrite(sys.argv[1], np.vstack(rows))
