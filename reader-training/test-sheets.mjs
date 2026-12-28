/**
 * Measures how well the app reads real scoresheets, from the photo to the finished game.
 *
 * usage: node test-sheets.mjs folder [model.onnx]
 *   folder  photos with the finished game next to them: club-night.jpg and club-night.pgn
 */
import { legalMoves, play, startPosition } from '../frontend/src/scan/board.js'
import { bestSpelling } from '../frontend/src/scan/ink.js'
import { reconstructGame } from '../frontend/src/scan/reconstruct.js'
import { readPicture } from '../frontend/src/scan/sheetReader.js'
import { findMove, loadReader, openPhoto, sheetsIn } from './sheets.mjs'

const [folder, model = new URL('../frontend/src/scan/chessReader.onnx', import.meta.url)] = process.argv.slice(2)
const PATIENCE = 40 // corrections after which a sheet counts as unreadable

/** Corrects the first wrong move and checks again until the game is right, as a careful user would. */
function correct(cells, game) {
  let out = reconstructGame(cells)
  const first = out
  let corrections = 0
  while (corrections < PATIENCE) {
    const wrong = game.findIndex((san, i) => out[i]?.san !== san)
    if (wrong < 0) break
    const next = out.map((cell, i) => (i === wrong ? { ...cell, locked: game[i] } : cell))
    while (next.length <= wrong) next.push({ raw: '', locked: game[next.length] })
    out = reconstructGame(next)
    corrections += 1
  }
  return { first, corrections }
}

/** In how many boxes the reader saw the move that was played, in any usual spelling. */
function countRead(cells, game) {
  const bare = (text) => text.replace(/[x=-]/g, '')
  let pos = startPosition()
  return game.filter((san, i) => {
    const moves = legalMoves(pos)
    const move = moves[findMove(moves, san)]
    pos = play(pos, move)
    return cells[i]?.ink && bare(cells[i].raw) === bare(bestSpelling(cells[i].ink, move).text)
  }).length
}

const percent = (share) => `${(100 * share).toFixed(1)}%`
const reader = await loadReader(model)
const sum = { sheets: 0, moves: 0, read: 0, right: 0, corrections: 0, unnoticed: 0, marked: 0 }
for (const { name, photo, game } of sheetsIn(folder)) {
  if (!game) continue
  let cells
  try {
    cells = await readPicture(await openPhoto(photo), reader)
  } catch (error) {
    console.log(`${name}: ${error.message}`)
    continue
  }
  const { first, corrections } = correct(cells.slice(0, game.length), game)
  const read = countRead(cells, game)
  const right = first.filter((move, i) => move.san === game[i]).length
  const unnoticed = first.filter((move, i) => move.status === 'ok' && move.san !== game[i]).length
  const marked = first.filter((move) => move.status !== 'ok').length
  sum.sheets += 1
  for (const [key, n] of Object.entries({ moves: game.length, read, right, corrections, unnoticed, marked })) sum[key] += n
  console.log(
    `${name}: ${game.length} moves, ${percent(read / game.length)} read letter for letter, ${percent(right / game.length)} right after the chess check, ` +
      `${corrections} corrections needed, ${marked} marked to look at, ${unnoticed} wrong without a mark`
  )
}
const each = (n) => (n / sum.sheets).toFixed(1)
console.log(
  `\n${sum.sheets} sheets, ${sum.moves} moves: ${percent(sum.read / sum.moves)} read letter for letter, ${percent(sum.right / sum.moves)} right after the chess check. ` +
    `Per sheet: ${each(sum.corrections)} corrections, ${each(sum.marked)} marked, ${each(sum.unnoticed)} wrong without a mark.`
)
