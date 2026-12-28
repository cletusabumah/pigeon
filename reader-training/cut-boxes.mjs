/**
 * Cuts the boxes out of photos of real scoresheets and labels them, to train the reader with.
 *
 * usage: node cut-boxes.mjs folder out
 *   folder  photos with the finished game (club-night.jpg and club-night.pgn) or with what is
 *           written in the boxes (club-night.txt) next to them; see sheetsIn()
 *   out     gets boxes.bin (the pictures) and boxes.json (where each starts, its width, what it
 *           says, which sheet it is from and which move it is)
 *
 * The sheets are cut up by the app's own code, so the boxes look exactly like the ones it reads.
 */
import fs from 'node:fs'
import path from 'node:path'
import { legalMoves, play, startPosition } from '../frontend/src/scan/board.js'
import { bestSpelling, LETTERS, textCost } from '../frontend/src/scan/ink.js'
import { readPicture, readTable } from '../frontend/src/scan/sheetReader.js'
import { findMove, loadReader, openPhoto, sheetsIn } from './sheets.mjs'

const [folder, out] = process.argv.slice(2)
const TOO_FAR_OFF = 40 // the box then shows something else, or was cut out in the wrong place
const EMPTY = 8 // boxes to keep of each sheet as examples of empty ones

/** What someone typed, as the reader should say it: 0-0 with letters, and nothing for a + or #. */
const asLabel = (text) => text.replaceAll('0', 'O').replace(/[+#!()]/g, '')
const isReadable = (label) => [...label].every((letter) => LETTERS.includes(letter))

/** How the player probably wrote each move: without the x, for example, if that fits the ink. */
function spellings(game, cells) {
  let pos = startPosition()
  return game.map((san, i) => {
    const moves = legalMoves(pos)
    const move = moves[findMove(moves, san)]
    pos = play(pos, move)
    return cells[i]?.ink ? bestSpelling(cells[i].ink, move).text : ''
  })
}

const reader = await loadReader(new URL('../frontend/src/scan/chessReader.onnx', import.meta.url))
fs.mkdirSync(out, { recursive: true })
const pixels = []
const index = []
let offset = 0
for (const { name, photo, game, written } of sheetsIn(folder)) {
  const pictures = new Map()
  const read = async (box) => {
    const ink = await reader(box)
    pictures.set(ink, box)
    return ink
  }
  let cells
  try {
    cells = await (written ? readTable : readPicture)(await openPhoto(photo), read)
  } catch (error) {
    console.log(`${name}: ${error.message}`)
    continue
  }

  const labels = written ? written.map(asLabel) : spellings(game, cells)
  let kept = 0
  const keep = (text, i) => {
    const box = pictures.get(cells[i].ink)
    pixels.push(box.data)
    index.push([offset, box.width, text, name, i])
    offset += box.data.length
    kept += 1
  }
  labels.forEach((text, i) => {
    const ink = cells[i]?.ink
    if (ink && text && isReadable(text) && (written || textCost(ink, text) < TOO_FAR_OFF)) keep(text, i)
  })
  console.log(`${name}: ${kept} of ${labels.length} moves`)
  const unused = cells.flatMap((cell, i) => (i >= labels.length && cell.empty ? [i] : []))
  for (let k = 0; k < unused.length; k += Math.max(1, unused.length / EMPTY)) keep('', unused[Math.floor(k)])
}
fs.writeFileSync(path.join(out, 'boxes.bin'), Buffer.concat(pixels))
fs.writeFileSync(path.join(out, 'boxes.json'), JSON.stringify(index))
