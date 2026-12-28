"""Trains the reader on drawn boxes, and on real ones if you have them.

usage: python train.py out.pt [--start weights.pt] [--samples 250000] [--rate 1e-3]
                       [--real data/ours data/hcs ...] [--test sheet1,sheet2]

--real takes folders made by cut-boxes.mjs or public-sheets.py. All are used equally often,
however many boxes they hold; name one twice to use it twice as often. The sheets in --test are
left out of the training and only used to measure how well the reader does on sheets it has
never seen.
"""
import argparse
import json
import multiprocessing
import random
import time

import cv2
import numpy as np
import torch
from torch import nn

from boxes import DATA, LETTERS, TALL, move_box, number_box
from model import chess_network

PRACTICE = 125_000  # boxes to draw
REAL = 0.65  # share of real boxes in the training, if there are any
BATCH = 48
NUMBER_OF = {letter: i + 1 for i, letter in enumerate(LETTERS)}


def draw(seed, count, path):
    random.seed(seed)
    np.random.seed(seed)
    index, offset = [], 0
    with open(f"{path}.bin", "wb") as file:
        while len(index) < count:
            if random.random() < 0.8:
                box, text = move_box(random.choice([88, 112, 136, 168, 192, 216, 248]))
            else:
                box, text = number_box(random.randint(24, 84))
                spare = -box.shape[1] % 8  # few different widths, so that batches fill up
                box = np.pad(box, ((0, 0), (0, spare)), "edge")
            file.write(box.tobytes())
            index.append((offset, box.shape[1], text, ""))
            offset += box.size
    json.dump(index, open(f"{path}.json", "w"))


class Boxes:
    """Boxes from a file, given out in batches of about the same width."""

    def __init__(self, path, wanted=lambda sheet: True):
        pixels = np.memmap(f"{path}.bin", np.uint8, "r")
        self.by_width = {}
        for offset, width, text, sheet, *_ in json.load(open(f"{path}.json")):
            if wanted(sheet):
                self.by_width.setdefault(width // 16, []).append((pixels, offset, width, text))

    def add(self, other):
        for width, boxes in other.by_width.items():
            self.by_width.setdefault(width, []).extend(boxes)

    def __len__(self):
        return sum(map(len, self.by_width.values()))

    def batch(self, size=BATCH):
        widths = list(self.by_width)
        width = random.choices(widths, [len(self.by_width[w]) for w in widths])[0]
        return [self.open(box) for box in random.choices(self.by_width[width], k=size)]

    @staticmethod
    def open(box):
        pixels, offset, width, text = box
        return np.array(pixels[offset:offset + TALL * width]).reshape(TALL, width), text


def vary(box):
    """The same box, as if photographed and written a little differently."""
    uniform, gauss, chance = random.uniform, random.gauss, random.random
    high, wide = box.shape
    stretch, squeeze = uniform(0.82, 1.2), uniform(0.88, 1.14)
    slant, slope = gauss(0, 0.12), gauss(0, 0.015)
    size = (max(24, int(wide * stretch)), high)
    move = np.float32([
        [stretch, slant, gauss(0, 4) - slant * high / 2],
        [slope, squeeze, (1 - squeeze) * high / 2 + gauss(0, 2) - slope * wide / 2],
    ])
    out = cv2.warpAffine(box, move, size, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
    paper = np.percentile(out, 80)
    out = (paper + (out - paper) * uniform(0.55, 1.5)) * uniform(0.8, 1.15)
    if chance() < 0.4:  # bend the strokes
        bend = lambda amount: amount * cv2.resize(
            np.random.randn(4, max(4, size[0] // 14)).astype(np.float32), size, interpolation=cv2.INTER_CUBIC)
        y, x = np.mgrid[0:high, 0:size[0]].astype(np.float32)
        out = cv2.remap(out, x + bend(1.6), y + bend(1.2), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    if chance() < 0.3:  # a thinner or thicker pen
        k = random.choice([2, 3])
        out = random.choice([cv2.dilate, cv2.erode])(out, np.ones((k, k - 1), np.uint8))
    if chance() < 0.4:
        out = cv2.GaussianBlur(out, (0, 0), uniform(0.3, 0.9))
    out += np.random.normal(0, uniform(0, 4), out.shape)
    return np.clip(out, 0, 255).astype(np.uint8)


def to_tensor(boxes):
    wide = max(box.shape[1] for box in boxes)
    x = np.stack([np.pad(box, ((0, 0), (0, wide - box.shape[1])), "edge") for box in boxes])
    x = torch.from_numpy(x.astype(np.float32) / 127.5 - 1)
    return x[:, None].expand(-1, 3, -1, -1).contiguous(memory_format=torch.channels_last)


def texts_of(scores):
    texts = []
    for row in scores.argmax(-1).tolist():
        texts.append("".join(LETTERS[c - 1] for i, c in enumerate(row) if c and (i == 0 or c != row[i - 1])))
    return texts


def measure(network, boxes):
    """The share of boxes read exactly. Signs do not count, because many players leave them out."""
    bare = lambda text: text.translate(str.maketrans("", "", "x-="))
    right = total = 0
    with torch.no_grad():
        for same_width in boxes.by_width.values():
            for i in range(0, len(same_width), BATCH):
                pictures, texts = zip(*map(boxes.open, same_width[i:i + BATCH]))
                right += sum(bare(a) == bare(b) for a, b in zip(texts_of(network(to_tensor(pictures))), texts))
                total += len(texts)
    return right / max(1, total)


def main():
    options = argparse.ArgumentParser()
    options.add_argument("out")
    options.add_argument("--start")
    options.add_argument("--samples", type=int, default=250_000)
    options.add_argument("--rate", type=float, default=1e-3)
    options.add_argument("--real", nargs="+", default=[])
    options.add_argument("--test", default="")
    options = options.parse_args()
    random.seed(0)
    np.random.seed(0)
    torch.manual_seed(0)

    workers = max(1, multiprocessing.cpu_count())
    paths = [DATA / f"practice{i}" for i in range(workers)]
    if not all(path.with_suffix(".json").exists() for path in paths):
        print("drawing practice boxes")
        with multiprocessing.Pool(workers) as pool:
            pool.starmap(draw, [(100 + i, PRACTICE // workers, path) for i, path in enumerate(paths)])
    practice = Boxes(paths[0])
    for path in paths[1:]:
        practice.add(Boxes(path))
    held_out = options.test.split(",")
    real = [Boxes(f"{folder}/boxes", lambda sheet: sheet not in held_out) for folder in options.real]
    test = Boxes(f"{options.real[0]}/boxes", lambda sheet: sheet in held_out) if real else []
    print(len(practice), "drawn boxes,", " + ".join(str(len(r)) for r in real) or "no", "real ones,", len(test), "to test with")

    network = chess_network().eval()  # eval() keeps the brightness statistics of the original
    if options.start:
        network.load_state_dict(torch.load(options.start, weights_only=True))
    network = network.to(memory_format=torch.channels_last)
    optimizer = torch.optim.AdamW(network.parameters(), lr=options.rate, weight_decay=1e-3)
    ctc = nn.CTCLoss(zero_infinity=True)
    steps = options.samples // BATCH
    began, average = time.time(), None
    for step in range(steps):
        for group in optimizer.param_groups:
            group["lr"] = options.rate * min(1, step / 80) * (0.5 + 0.5 * np.cos(np.pi * step / steps) + 0.01)
        if real and random.random() < REAL:
            boxes, texts = zip(*[(vary(box), text) for box, text in random.choice(real).batch()])
        else:
            boxes, texts = zip(*[(vary(box) if random.random() < 0.5 else box, text) for box, text in practice.batch()])
        with torch.autocast("cpu", torch.bfloat16):
            scores = network(to_tensor(boxes))
        chances = scores.float().log_softmax(-1).transpose(0, 1)
        target = torch.tensor([NUMBER_OF[c] for text in texts for c in text])
        loss = ctc(chances, target, torch.full((BATCH,), len(chances)), torch.tensor([len(t) for t in texts]))
        optimizer.zero_grad()
        loss.backward()
        nn.utils.clip_grad_norm_(network.parameters(), 5)
        optimizer.step()
        average = loss.item() if average is None else 0.97 * average + 0.03 * loss.item()
        if step % 500 == 499 or step == steps - 1:
            report = f", unseen sheets read exactly: {measure(network, test):.1%}" if test else ""
            print(f"{step + 1}/{steps}, {(time.time() - began) / 60:.0f} min: loss {average:.3f}{report}", flush=True)
            torch.save(network.state_dict(), options.out)


if __name__ == "__main__":
    main()
