"""Writes trained weights as the model file the app loads.

usage: python export.py weights.pt ../frontend/src/scan/chessReader.onnx
"""
import os
import sys

import numpy as np
import onnx
import onnxruntime
import torch
from onnx import TensorProto, helper, numpy_helper
from onnx2torch import convert

from boxes import LETTERS, TALL
from model import chess_graph, constants, replace


def main(weights, path):
    model = chess_graph()
    graph = model.graph
    trained = torch.load(weights, weights_only=True)

    # Find each table that was trained by the numbers it had before.
    stored = {}
    for tensor in constants(graph):
        stored.setdefault(numpy_helper.to_array(tensor).tobytes(), []).append(tensor)
    places = {name: stored.get(before.numpy().tobytes()) for name, before in convert(model).state_dict().items()}
    for name, tensors in places.items():
        for tensor in tensors or []:
            shape = numpy_helper.to_array(tensor).shape
            replace(tensor, trained[name].numpy().astype(np.float32).reshape(shape))

    # Our pictures are grey, so the three colour channels can be added up into one.
    picture = graph.input[0].name
    (first,) = [node for node in graph.node if picture in node.input]
    (kernel,) = [t for t in graph.initializer if t.name == first.input[1]]
    replace(kernel, numpy_helper.to_array(kernel).sum(1, keepdims=True))
    first.input[0] = "box"
    del graph.input[:]
    graph.input.append(helper.make_tensor_value_info("box", TensorProto.FLOAT, [1, 1, TALL, "width"]))

    scores = graph.output[0].name
    graph.node.append(helper.make_node("Softmax", [scores], ["odds"], axis=-1))
    del graph.output[:]
    graph.output.append(helper.make_tensor_value_info("odds", TensorProto.FLOAT, [1, "slices", len(LETTERS) + 1]))
    model.producer_name = "pigeon"
    model.doc_string = (
        "Reads one box of a chess scoresheet. Fine-tuned from PP-OCRv6_tiny_rec, "
        "Copyright (c) PaddlePaddle Authors, Apache License 2.0. See reader-training/README.md."
    )
    onnx.checker.check_model(model)
    onnx.save(model, path)

    # The file must say the same as the network that was trained.
    network = convert(chess_graph()).eval()
    network.load_state_dict(trained)
    box = np.random.rand(1, 1, TALL, 176).astype(np.float32) * 2 - 1
    with torch.no_grad():
        expected = network(torch.from_numpy(box).expand(-1, 3, -1, -1)).softmax(-1).numpy()
    (odds,) = onnxruntime.InferenceSession(path).run(None, {"box": box})
    assert np.abs(odds - expected).max() < 1e-4, "the exported model gives other answers"
    print(f"{path}: {os.path.getsize(path) / 1e6:.1f} MB")


if __name__ == "__main__":
    main(*sys.argv[1:3])
