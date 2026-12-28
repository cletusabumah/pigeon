/**
 * Turns games into training material for fit.py: every position, every legal move, what the
 * app's own humanMoves.js notes about each move, and which move was played.
 *
 * usage: node positions.mjs games.txt out    (one game per line, as moves separated by spaces)
 */
import fs from 'node:fs'
import { legalMoves, play, startPosition } from '../../frontend/src/scan/board.js'
import { describe } from '../../frontend/src/scan/humanMoves.js'
import { findMove } from '../sheets.mjs'

const [input, output] = process.argv.slice(2)
const NAMES = `${output}.names.json`
const LETTERS = ' PNBRQK'

const numbers = new Map() // the notes get numbers from 1 up, 0 means "nothing"
const numberOf = (name) => {
  if (!numbers.has(name)) numbers.set(name, numbers.size + 1)
  return numbers.get(name)
}

const games = fs.readFileSync(input, 'utf8').split('\n').filter(Boolean)
const positionFile = fs.openSync(`${output}.positions`, 'w')
const moveFile = fs.openSync(`${output}.moves`, 'w')
let count = 0
for (const [game, line] of games.entries()) {
  const positionRows = []
  const moveRows = []
  const played = []
  let pos = startPosition()
  for (const [ply, san] of line.split(' ').entries()) {
    const moves = legalMoves(pos)
    const chosen = findMove(moves, san)
    if (chosen < 0) break
    const [reply, earlier] = [played.at(-1), played.at(-2)]
    if (moves.length > 1) {
      const flip = pos.turn > 0 ? 0 : 56 // always seen from the side of the player to move
      const seen = (s) => ((s >> 4) * 8 + (s & 7)) ^ flip

      // 76 bytes: 64 squares (0 empty, 1-6 own pieces, 7-12 the opponent's), then the numbers below
      const row = Buffer.alloc(76)
      for (let s = 0; s < 128; s += 1) {
        const piece = s & 0x88 ? 0 : pos.squares[s] * pos.turn
        if (piece) row[seen(s)] = piece > 0 ? piece : 6 - piece
      }
      row[64] = Math.min(255, ply)
      row[65] = moves.length
      row[66] = chosen
      row[67] = reply ? seen(reply.to) + 1 : 0
      row[68] = reply ? seen(reply.from) + 1 : 0
      row[69] = earlier ? seen(earlier.to) + 1 : 0
      row.writeUInt32LE(game, 72)
      positionRows.push(row)

      // 16 bytes: from, to, piece, promotion, then up to 12 notes
      const notes = describe(pos, moves, ply, reply, earlier)
      moves.forEach((m, i) => {
        const bytes = [seen(m.from), seen(m.to), LETTERS.indexOf(m.piece), m.promotion, ...notes[i].map(numberOf)]
        if (bytes.length > 16) throw new Error('more than 12 notes about one move')
        moveRows.push(Buffer.from([...bytes, ...Array(16 - bytes.length).fill(0)]))
      })
      count += 1
    }
    played.push(moves[chosen])
    pos = play(pos, moves[chosen])
  }
  fs.writeSync(positionFile, Buffer.concat(positionRows))
  fs.writeSync(moveFile, Buffer.concat(moveRows))
}
fs.writeFileSync(NAMES, JSON.stringify([...numbers.keys()]))
console.log(`${games.length} games, ${count} positions`)
