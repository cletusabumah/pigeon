import assert from 'node:assert/strict'
import test from 'node:test'
import { legalMoves, play, squareName, startPosition } from './board.js'
import { humanCosts } from './humanMoves.js'

/** Plays moves like "e2e4" and returns what humanCosts() needs, with the costs by move. */
function after(line) {
  let pos = startPosition()
  const played = []
  for (const text of line.split(' ')) {
    const move = legalMoves(pos).find((m) => squareName(m.from) + squareName(m.to) === text)
    played.push(move)
    pos = play(pos, move)
  }
  const moves = legalMoves(pos)
  const costs = humanCosts(pos, moves, played.length, played.at(-1), played.at(-2))
  return Object.fromEntries(moves.map((m, i) => [squareName(m.from) + squareName(m.to), costs[i]]))
}

test('gives a probability to every legal move', () => {
  const total = Object.values(after('e2e4 e7e5')).reduce((sum, cost) => sum + Math.exp(-cost), 0)
  assert.ok(Math.abs(total - 1) < 1e-9)
})

test('expects people to take back and not to give pieces away', () => {
  const costs = after('e2e4 d7d5 e4d5')
  assert.equal(Object.entries(costs).sort((a, b) => a[1] - b[1])[0][0], 'd8d5')
  const queenOut = after('e2e4 e7e5 d1h5 b8c6')
  assert.ok(queenOut.h5h7 > queenOut.g1f3 + 1.5) // Qxh7 loses the queen
})
