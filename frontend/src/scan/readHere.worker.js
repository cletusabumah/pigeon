/** Runs the reader for sheetReader.js: a small neural network that knows chess handwriting. */
import * as ort from 'onnxruntime-web/wasm'
import runtime from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import model from './chessReader.onnx?url'
import { packInk } from './ink.js'
import { readPicture } from './sheetReader.js'

ort.env.wasm.numThreads = 1 // several threads need HTTP headers that GitHub Pages cannot send

/**
 * The runtime is 15 MB, or 4 MB compressed. Not every host compresses it on the way, so the
 * published site has a compressed copy next to it (made in pages.yml) that is unpacked here.
 */
async function loadRuntime() {
  try {
    const packed = await fetch(`${runtime}.gz`)
    return await new Response(packed.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  } catch {
    return (await fetch(runtime)).arrayBuffer() // there is no such copy, or this browser cannot unpack it
  }
}

async function start() {
  ort.env.wasm.wasmBinary = await loadRuntime()
  return ort.InferenceSession.create(model)
}

let starting

onmessage = async ({ data: { id, picture } }) => {
  try {
    starting ??= start()
    const session = await starting.catch((error) => {
      starting = null
      if (/SIMD/.test(error.message)) throw new Error('This browser is too old for the reader on the device. Update it and try again.')
      throw new Error('The reader could not be downloaded. Check your connection and try again.')
    })
    const read = async ({ data, width, height }) => {
      const pixels = Float32Array.from(data, (v) => v / 127.5 - 1)
      const { odds } = await session.run({ box: new ort.Tensor('float32', pixels, [1, 1, height, width]) })
      return packInk(odds.data, odds.dims[1])
    }
    postMessage({ id, cells: await readPicture(picture, read, (rows) => postMessage({ id, rows })) })
  } catch (error) {
    postMessage({ id, error: error.message, code: error.code })
  }
}
