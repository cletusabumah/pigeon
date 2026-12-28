/**
 * How far is what we read from a given legal move?
 *
 * Players rarely write textbook notation. The same capture turns up as "Qxd5", "Qd5",
 * "QxN" or "QxNd5", and readers mix up look-alike characters (c/e, h/b, K/R). matchCost()
 * is 0 when the reading is simply that move, and grows as the two drift apart, so that
 * reconstruct.js can weigh one explanation of a scoresheet against another.
 */
import { squareName } from './board.js'

// Characters that get mistaken for one another, with the cost of assuming that happened.
// Ordered by how often each pair is really confused on tournament scoresheets.
const LOOKALIKES = {
  0.3: ['ce', 'b6', 'g9', 'gq', 'B8', 'QO', 'Q0', 'QG', 'NH', 'NM', 'NW', 'KR', 'KH', 'l1', 'I1', 'S5', 'O0'],
  0.4: ['ag', '35', '17', 'cd', 'ad', 'BR', 'bh', '18', '27', 'hN', 'fF'],
  0.55: ['67', 'bc', 'de', 'fh', 'fg', '45', '68', 'bg', '26', '56', 'ef', 'NR', 'NK', 'ac', 'cf', 'BN', 'ch', '38', '49', '14'],
  0.7: ['12', '23', '34', '36', 'df', 'bf', 'dg', 'ae', 'bd', 'gh', 'eg', 'cg', '25', '28', '37', '47', '78', '58', '89', 'NQ', 'BK', 'BQ', 'QR'],
}
const CONFUSION = new Map()
for (const [cost, pairs] of Object.entries(LOOKALIKES)) {
  for (const [a, b] of pairs) CONFUSION.set(a + b, Number(cost)).set(b + a, Number(cost))
}

function substitute(read, written) {
  if (read === written) return 0
  // "nf3" for "Nf3" is harmless, but b/B can be a pawn or a bishop.
  if (read.toLowerCase() === written.toLowerCase()) return written.toLowerCase() === 'b' ? 0.3 : 0.15
  return CONFUSION.get(read + written) ?? 1
}

// Many players leave the "x" out. Writing one when nothing was captured is far stranger.
const extra = (ch) => (ch === 'x' ? 0.5 : ch === '-' || ch === '=' ? 0.05 : 0.8)
const missing = (ch) => (ch === 'x' ? 0.1 : ch === '-' || ch === '=' ? 0.05 : 0.8)

/** Edit distance between the reading and a spelling, with the costs above. */
function distance(reading, spelling) {
  let above = [0]
  for (let j = 0; j < spelling.length; j += 1) above.push(above[j] + missing(spelling[j]))
  for (const ch of reading) {
    const row = [above[0] + extra(ch)]
    for (let j = 0; j < spelling.length; j += 1) {
      row.push(Math.min(above[j] + substitute(ch, spelling[j]), above[j + 1] + extra(ch), row[j] + missing(spelling[j])))
    }
    above = row
  }
  return above[spelling.length]
}

/** Drop everything that does not identify the move: numbers, checks, "!?", draw offers. */
export function cleanReading(text) {
  const s = String(text ?? '')
    .replace(/[×✕*:X]/g, 'x')
    .replace(/[–—−]/g, '-')
    .replace(/\(=\)|\s+|^\s*\d+\.+/g, '')
    .replace(/e\.?p\.?$/i, '')
    .replace(/[()/+#†‡!?.,;'"]+/g, '')
  if (/^[0oOQ]-?[0oOQ]-?[0oOQ]$/.test(s)) return 'O-O-O'
  if (/^[0oOQ]-?[0oOQ]$/.test(s)) return 'O-O'
  return s
}

/** The ways a player might write this move, each with a small cost for being less usual. */
function spellings({ piece, from, to, captured, promotion }) {
  const start = squareName(from)
  const square = squareName(to)
  if (piece === 'K' && Math.abs(to - from) === 2) return [[to > from ? 'O-O' : 'O-O-O', 0]]
  const x = captured && 'x'
  const list = [[piece + start + x + square, 0]]
  if (piece !== 'P') {
    list.push([piece + x + square, 0], [piece + start[0] + x + square, 0], [piece + start[1] + x + square, 0])
    if (x) list.push([`${piece}x${captured}`, 0.1], [`${piece}x${captured}${square}`, 0.05], [`${piece}x${square[0]}`, 0.4])
    return list
  }
  list.push([start + x + square, 0], [`P${x}${square}`, 0.05])
  if (x) {
    const file = start[0]
    list.push([`${file}x${square}`, 0], [`${file}x${square[0]}`, 0.1], [`Px${captured}`, 0.2])
    list.push([`${file}x${captured}`, 0.15], [`${file}x${captured}${square}`, 0.05])
  } else {
    list.push([square, 0])
  }
  if (!promotion) return list
  const letter = ' PNBRQ'[promotion]
  return list.flatMap(([text, cost]) => [
    [`${text}=${letter}`, cost],
    [text, cost + (letter === 'Q' ? 0.15 : 1.5)],
  ])
}

/**
 * @param {string} reading  output of cleanReading()
 * @param {object} move     a move from legalMoves() in board.js
 */
export function matchCost(reading, move) {
  let best = Infinity
  for (const [text, cost] of spellings(move)) {
    if (cost < best) best = Math.min(best, cost + distance(reading, text))
  }
  return best
}
