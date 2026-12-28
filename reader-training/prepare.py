"""Gets the raw material for the practice handwriting ready: letters and fonts.

usage: python prepare.py folder-with-emnist node_modules/@fontsource

Writes data/letters.npz (handwritten letters, thinned to lines one pixel wide, so that boxes.py
can redraw them with any pen) and data/fonts/{hand,print}/*.ttf. See README.md for the sources.
"""
import gzip
import sys
from pathlib import Path

import cv2
import numpy as np
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont
from skimage.morphology import skeletonize

DATA = Path(__file__).parent / "data"
NEEDED = "KQRBNabcdefgh123456789xO0-+="
PRINT_FONTS = set("""arimo cousine eb-garamond lato libre-baskerville merriweather open-sans pt-serif
                     roboto roboto-condensed source-serif-4 tinos""".split())
# Which EMNIST classes to use for each character of chess notation. Its "balanced" set does not
# tell c from C, k from K, o from O and x from X, which are written alike anyway.
SOURCES = {**{c: c for c in "KQRBNabdefgh3456789"}, "c": "C", "x": "X", "O": "O0", "1": "1I", "2": "2Z"}
LOOKALIKE = "0IZ"  # taken in smaller numbers, because they are not quite the same shape


def read_idx(path):
    raw = gzip.open(path).read()
    sizes = np.frombuffer(raw, ">u4", raw[3], 4)
    return np.frombuffer(raw, np.uint8, offset=4 + 4 * raw[3]).reshape(sizes)


def thin(picture):
    large = cv2.resize(picture, (84, 84), interpolation=cv2.INTER_CUBIC) > 110
    line = skeletonize(large)
    ys, xs = np.nonzero(line)
    if len(xs) < 12:
        return None
    return line[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def letters(folder):
    folder = Path(folder)
    pictures = read_idx(folder / "emnist-balanced-train-images-idx3-ubyte.gz").transpose(0, 2, 1)  # stored sideways
    labels = read_idx(folder / "emnist-balanced-train-labels-idx1-ubyte.gz")
    mapping = [line.split() for line in open(folder / "emnist-balanced-mapping.txt")]
    label_of = {chr(int(code[1])): int(code[0]) for code in mapping}
    out = {}
    for character, sources in SOURCES.items():
        found = []
        for source in sources:
            some = pictures[labels == label_of[source]][: 500 if source in LOOKALIKE else 2800]
            found += [line for line in map(thin, some) if line is not None]
        # packed one after the other: heights, widths and all the pixels
        out[f"{ord(character)}_sizes"] = np.array([line.shape for line in found], np.uint8)
        out[f"{ord(character)}_pixels"] = np.packbits(np.concatenate([line.ravel() for line in found]))
        print(character, len(found), end="  ", flush=True)
    np.savez_compressed(DATA / "letters.npz", **out)
    print()


def has_small_letters(path):
    """False for fonts that draw small letters as capitals."""
    font = ImageFont.truetype(str(path), 60)

    def shape(character):
        left, top, right, bottom = font.getbbox(character)
        picture = Image.new("L", (max(1, right - left), max(1, bottom - top)))
        ImageDraw.Draw(picture).text((-left, -top), character, font=font, fill=255)
        return np.array(picture.resize((24, 32))) > 90

    pairs = [(shape(c), shape(c.upper())) for c in "bdeghf"]
    return sum((a & b).sum() / max(1, (a | b).sum()) > 0.62 for a, b in pairs) <= 1


def fonts(folder):
    kept = 0
    for package in sorted(Path(folder).iterdir()):
        files = [f for f in package.glob("files/*-latin-400-normal.woff2") if "-latin-ext-" not in f.name]
        if not files:
            continue
        font = TTFont(files[0])
        if not set(map(ord, NEEDED)) <= set(font.getBestCmap()):
            continue
        target = DATA / "fonts" / ("print" if package.name in PRINT_FONTS else "hand") / f"{package.name}.ttf"
        target.parent.mkdir(parents=True, exist_ok=True)
        font.flavor = None
        font.save(target)
        if package.name not in PRINT_FONTS and not has_small_letters(target):
            target.unlink()
            continue
        kept += 1
    print(kept, "fonts")


if __name__ == "__main__":
    DATA.mkdir(exist_ok=True)
    letters(sys.argv[1])
    fonts(sys.argv[2])
