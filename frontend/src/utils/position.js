import { Chess } from 'chess.js'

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

/** The board before the first move and after each one, and what was taken by then. Ends before a move that is not possible. */
export function playThrough(sans) {
  const chess = new Chess()
  const steps = [{ fen: chess.fen(), taken: [] }]
  for (const san of sans) {
    try {
      const { from, to, color, captured } = chess.move(san)
      const piece = captured && (color === 'w' ? 'b' : 'w') + captured.toUpperCase()
      const before = steps.at(-1).taken
      steps.push({ fen: chess.fen(), from, to, taken: piece ? [...before, piece] : before })
    } catch {
      break
    }
  }
  return steps
}

/** What each side has taken at a step of playThrough, most valuable first, and by how many points White is ahead. */
export function captured({ fen, taken }) {
  const squares = squaresOf(fen)
  const lost = (color) => Object.keys(WORTH).flatMap((type) => taken.filter((piece) => piece === color + type))
  const points = (color) => squares.reduce((sum, piece) => sum + ((piece?.[0] === color && WORTH[piece[1]]) || 0), 0)
  return { byWhite: lost('b'), byBlack: lost('w'), lead: points('w') - points('b') }
}
