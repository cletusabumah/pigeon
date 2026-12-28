/** What the scripts for real sheets share: photos, their games, and the reader itself. */
import fs from 'node:fs'
import path from 'node:path'
import { Chess } from 'chess.js'
import * as ort from 'onnxruntime-web'
import sharp from 'sharp'
import { squareName } from '../frontend/src/scan/board.js'
import { packInk } from '../frontend/src/scan/ink.js'
import { fitForReading } from '../frontend/src/scan/prepareImage.js'

ort.env.wasm.numThreads = 1
ort.env.logLevel = 'error'

/**
 * Every photo in the folder that we know something about. Next to club-night.jpg belongs
 *   club-night.pgn  the game that was played, and/or
 *   club-night.txt  what is written in the boxes, letter for letter, separated by spaces, with
 *                   a ? for a box that is empty or illegible
 * @returns {Array<{ name: string, photo: string, game?: string[], written?: string[] }>}
 */
export function sheetsIn(folder) {
  const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null)
  return fs
    .readdirSync(folder)
    .filter((file) => /\.(jpe?g|png|webp)$/i.test(file))
    .map((file) => {
      const name = path.parse(file).name
      const pgn = read(path.join(folder, `${name}.pgn`))
      const chess = new Chess()
      if (pgn) chess.loadPgn(pgn)
      const written = read(path.join(folder, `${name}.txt`))?.trim().split(/\s+/)
      return { name, photo: path.join(folder, file), game: pgn ? chess.history() : undefined, written }
    })
    .filter(({ game, written }) => game || written)
}

/** The photo as the app sees it: upright, no larger than prepareImage() makes it, and grey. */
export async function openPhoto(file) {
  const upright = await sharp(file).rotate().toBuffer({ resolveWithObject: true })
  const size = fitForReading(upright.info.width, upright.info.height)
  const { data, info } = await sharp(upright.data)
    .resize({ ...size, fit: 'fill' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { gray: new Uint8Array(data), width: info.width, height: info.height }
}

/** The same as in readHere.worker.js, for Node. */
export async function loadReader(model) {
  const session = await ort.InferenceSession.create(fs.readFileSync(model), { executionProviders: ['wasm'] })
  return async ({ data, width, height }) => {
    const pixels = Float32Array.from(data, (v) => v / 127.5 - 1)
    const { odds } = await session.run({ box: new ort.Tensor('float32', pixels, [1, 1, height, width]) })
    return packInk(odds.data, odds.dims[1])
  }
}

const LETTERS = ' PNBRQK'
const MOVE = /^([KQRBN])?([a-h])?([1-8])?x?([a-h][1-8])(?:=?([QRBN]))?$/

/** The number of a written move in the list from legalMoves(), or -1. */
export function findMove(moves, san) {
  const text = san.replace(/[+#!?]/g, '')
  if (/^[O0]-[O0]/.test(text)) {
    const step = text.length > 3 ? -2 : 2
    return moves.findIndex((m) => m.piece === 'K' && m.to - m.from === step)
  }
  const [, piece = 'P', file, rank, square, promotion = 'Q'] = MOVE.exec(text) ?? []
  return moves.findIndex((m) => {
    const from = squareName(m.from)
    return (
      m.piece === piece &&
      squareName(m.to) === square &&
      (!file || from[0] === file) &&
      (!rank || from[1] === rank) &&
      (!m.promotion || LETTERS[m.promotion] === promotion)
    )
  })
}
