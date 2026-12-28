import { Chess } from 'chess.js'

const FULL_SET = { Q: 1, R: 2, B: 2, N: 2, P: 8 }
const WORTH = { Q: 9, R: 5, B: 3, N: 3, P: 1 }

/** The squares of a position from a8 to h1: 'wK', 'bP' and so on, or null if nothing is there. */
export function squaresOf(fen) {
  const [placement] = fen.split(' ')
  return placement
    .replaceAll('/', '')
    .replace(/\d/g, (empty) => ' '.repeat(empty))
    .split('')
    .map((letter) => (letter === ' ' ? null : (letter === letter.toUpperCase() ? 'w' : 'b') + letter.toUpperCase()))
}

/** The board before the first move and after each one. Ends before a move that is not possible. */
export function playThrough(sans) {
  const chess = new Chess()
  const steps = [{ fen: chess.fen() }]
  for (const san of sans) {
    try {
      const { from, to } = chess.move(san)
      steps.push({ fen: chess.fen(), from, to })
    } catch {
      break
    }
  }
  return steps
}

/** The pieces that each side has taken, most valuable first, and by how many points White is ahead. */
export function captured(fen) {
  const left = squaresOf(fen)
  const count = (piece) => left.filter((p) => p === piece).length
  const lost = (color) => Object.entries(FULL_SET).flatMap(([type, all]) => Array(Math.max(0, all - count(color + type))).fill(color + type))
  const points = (color) => Object.entries(WORTH).reduce((sum, [type, worth]) => sum + worth * count(color + type), 0)
  return { byWhite: lost('b'), byBlack: lost('w'), lead: points('w') - points('b') }
}
