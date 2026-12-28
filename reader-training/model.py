"""PaddleOCR's smallest text recogniser (PP-OCRv6 tiny, Apache-2.0) as a starting point, with its
last layer cut down from thousands of characters to the ones in chess notation."""
from pathlib import Path

import onnx
from onnx import TensorProto, helper, numpy_helper
from onnx2torch import convert

from boxes import DATA, LETTERS

ORIGINAL = DATA / "PP-OCRv6_tiny_rec.onnx"
CHARACTERS = DATA / "ppocrv6_tiny_dict.txt"


def constants(graph):
    """Every table of numbers in the graph, whichever way it is stored."""
    yield from graph.initializer
    for node in graph.node:
        if node.op_type == "Constant":
            yield from (a.t for a in node.attribute if a.name == "value")


def replace(tensor, values):
    new = numpy_helper.from_array(values, tensor.name)
    tensor.CopyFrom(new)


def chess_graph():
    model = onnx.load(ORIGINAL)
    graph = model.graph
    characters = Path(CHARACTERS).read_text(encoding="utf8").split("\n")
    characters[-1] = " "
    # The file starts with the "no character" sign that CTC needs, which stays number 0.
    keep = [0] + [characters.index(c) for c in LETTERS]
    for tensor in constants(graph):
        values = numpy_helper.to_array(tensor)
        if values.ndim and values.shape[-1] == len(characters):
            replace(tensor, values[..., keep].copy())

    # Leave out everything after the scores, because training needs them raw.
    made_by = {name: node for node in graph.node for name in node.output}
    last = made_by[graph.output[0].name]
    while last.op_type == "Identity":
        last = made_by[last.input[0]]
    assert last.op_type == "Softmax"
    scores = last.input[0]
    needed, nodes = {scores}, []
    for node in reversed(graph.node):
        if needed & set(node.output):
            nodes.append(node)
            needed |= set(node.input)
    del graph.node[:], graph.output[:], graph.value_info[:]
    graph.node.extend(reversed(nodes))
    graph.output.append(helper.make_tensor_value_info(scores, TensorProto.FLOAT, None))
    return model


def chess_network():
    network = convert(chess_graph())
    for parameter in network.parameters():
        parameter.requires_grad_(True)
    return network
