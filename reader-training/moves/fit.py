"""Fits "which move would a person play here?" and writes it as the app's humanMoves.json.

usage: python fit.py positions-from-positions.mjs ../../frontend/src/scan/humanMoves.json

The score of a move is the sum of
  - a weight for each note that humanMoves.js makes about it ("takes back", "leaves a rook"),
  - a weight for the piece on the squares it leaves and reaches, by phase of the game,
  - how well those two squares fit a summary of the whole position, which a small network makes.
A softmax over all legal moves turns the scores into probabilities. One game in 40 is kept
apart to measure how good they are.
"""
import base64
import json
import sys
import time

import numpy as np
import torch
from torch import nn

HIDDEN = 64
EPOCHS = 4
BATCH = 1024
RATE = 4e-3

POSITION = np.dtype([("board", "u1", 64), ("ply", "u1"), ("count", "u1"), ("chosen", "u1"),
                     ("reply_to", "u1"), ("reply_from", "u1"), ("earlier_to", "u1"), ("unused", "u1", 2), ("game", "<u4")])
MOVE = np.dtype([("from", "u1"), ("to", "u1"), ("piece", "u1"), ("promotion", "u1"), ("notes", "u1", 12)])
NOTHING = 896  # a row that stays zero, for the first moves of the game


class Positions:
    def __init__(self, name):
        self.positions = np.fromfile(f"{name}.positions", POSITION)
        self.moves = np.fromfile(f"{name}.moves", MOVE)
        self.start = np.concatenate([[0], np.cumsum(self.positions["count"], dtype=np.int64)])
        value = np.zeros(13)
        value[2:6] = value[8:12] = [3, 3.2, 5, 9]  # knight, bishop, rook, queen, as in humanMoves.js
        material = value[self.positions["board"]].sum(1)
        self.phase = np.where(self.positions["ply"] < 20, 0, np.where(material > 26, 1, 2))

    def batch(self, index):
        some = self.positions[index]
        count = some["count"].astype(np.int64)
        first = np.cumsum(count) - count
        owner = np.repeat(np.arange(len(index)), count)
        moves = self.moves[np.repeat(self.start[index] - first, count) + np.arange(count.sum())]
        where, square = np.nonzero(some["board"])
        pieces = (some["board"][where, square].astype(np.int64) - 1) * 64 + square
        last = [np.where(some[key] > 0, base + some[key].astype(np.int64) - 1, NOTHING)
                for key, base in (("reply_to", 768), ("reply_from", 832), ("earlier_to", 897))]
        piece = (moves["piece"].astype(np.int64) - 1) * 64
        inputs = dict(
            owner=owner, first=first, chosen=some["chosen"].astype(np.int64),
            pieces=pieces, offsets=np.searchsorted(where, np.arange(len(index))), last=np.stack(last, 1),
            to=piece + moves["to"], start=piece + moves["from"], phase=np.repeat(self.phase[index], count) * 384,
            promotion=moves["promotion"].astype(np.int64), notes=moves["notes"].astype(np.int64))
        return {key: torch.from_numpy(value) for key, value in inputs.items()}


class Model(nn.Module):
    def __init__(self):
        super().__init__()
        self.notes = nn.Embedding(256, 1, padding_idx=0)
        self.promotion = nn.Embedding(8, 1)
        self.to_phase = nn.Embedding(3 * 384, 1)
        self.from_phase = nn.Embedding(3 * 384, 1)
        for table in (self.notes, self.promotion, self.to_phase, self.from_phase):
            nn.init.zeros_(table.weight)
        self.board = nn.EmbeddingBag(961, HIDDEN, mode="sum")
        self.last = nn.Embedding(961, HIDDEN, padding_idx=NOTHING)
        self.bias = nn.Parameter(torch.zeros(HIDDEN))
        self.to_square = nn.Embedding(384, HIDDEN)
        self.from_square = nn.Embedding(384, HIDDEN)
        for table, spread in ((self.board, 0.12), (self.last, 0.12), (self.to_square, 0.05), (self.from_square, 0.05)):
            nn.init.normal_(table.weight, 0, spread)
        with torch.no_grad():
            self.last.weight[NOTHING] = 0

    def forward(self, d):
        simple = (self.notes(d["notes"]).sum(1) + self.promotion(d["promotion"])
                  + self.to_phase(d["phase"] + d["to"]) + self.from_phase(d["phase"] + d["start"]))
        summary = (self.board(d["pieces"], d["offsets"]) + self.last(d["last"]).sum(1) + self.bias).clamp(0, 1)
        fit = summary[d["owner"]] * (self.to_square(d["to"]) + self.from_square(d["start"]))
        return simple[:, 0] + fit.sum(1)


def surprise(scores, d):
    """For each position: -ln of the probability of the move that was played, and whether it came first."""
    size = len(d["first"])
    top = torch.full((size,), -1e9).scatter_reduce(0, d["owner"], scores.detach(), "amax")
    total = torch.zeros(size).index_add(0, d["owner"], torch.exp(scores - top[d["owner"]]))
    played = scores[d["first"] + d["chosen"]]
    return top + total.log() - played, played >= top


def test(model, data, index):
    with torch.no_grad():
        parts = [surprise(model(d), d) for d in map(data.batch, np.array_split(index, max(1, len(index) // 4096)))]
    return tuple(torch.cat(p).float().mean().item() for p in zip(*parts))


def save(model, names, path):
    board = model.board.weight.detach().numpy().copy()
    board[768:] = model.last.weight.detach().numpy()[768:]
    tables = {
        "board": board,
        "to": model.to_square.weight.detach().numpy(),
        "from": model.from_square.weight.detach().numpy(),
        "toPhase": model.to_phase.weight.detach().numpy(),
        "fromPhase": model.from_phase.weight.detach().numpy(),
        "bias": model.bias.detach().numpy(),
    }
    scales, raw = {}, b""  # one byte per number is plenty
    for key, table in tables.items():
        scales[key] = float(f"{np.abs(table).max() / 127:.4g}")
        raw += np.clip(np.round(table / scales[key]), -127, 127).astype(np.int8).tobytes()
    weight = lambda table, i: round(table.weight[i].item(), 2)
    out = {
        "hidden": HIDDEN,
        "scales": scales,
        "notes": dict(sorted((name, weight(model.notes, i + 1)) for i, name in enumerate(names))),
        "promotion": [weight(model.promotion, i) for i in range(6)],
        "tables": base64.b64encode(raw).decode(),
    }
    with open(path, "w") as file:
        json.dump(out, file, indent=1)
        file.write("\n")


def main(source, target):
    torch.manual_seed(0)
    np.random.seed(0)
    data = Positions(source)
    unseen = data.positions["game"] % 40 == 0
    train, held_out = np.flatnonzero(~unseen), np.flatnonzero(unseen)
    model = Model()
    optimizer = torch.optim.Adam(model.parameters(), lr=RATE)
    steps = EPOCHS * len(train) // BATCH
    began = time.time()
    order = []
    for step in range(steps):
        if len(order) < BATCH:
            order = np.random.permutation(train)
        index, order = order[:BATCH], order[BATCH:]
        for group in optimizer.param_groups:
            group["lr"] = RATE * min(1, step / 100) * (0.5 + 0.5 * np.cos(np.pi * step / steps) + 0.01)
        d = data.batch(index)
        loss = surprise(model(d), d)[0].mean()
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
        if step % 500 == 499 or step == steps - 1:
            nats, first = test(model, data, held_out)
            print(f"{step + 1}/{steps}, {time.time() - began:.0f} s: unseen games {nats:.3f} nats per move, first guess right {first:.1%}", flush=True)
    save(model, json.load(open(f"{source}.names.json")), target)


if __name__ == "__main__":
    main(*sys.argv[1:3])
