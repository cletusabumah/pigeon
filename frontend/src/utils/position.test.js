import assert from 'node:assert/strict'
import { test } from 'node:test'
import { captured, playThrough, squaresOf } from './position.js'

test('puts every piece on its square', () => {
  const squares = squaresOf('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')
  assert.equal(squares.length, 64)
  assert.equal(squares[0], 'bR') // a8
  assert.equal(squares[36], 'wP') // e4
  assert.equal(squares[52], null) // e2
  assert.equal(squares[60], 'wK') // e1
})

test('plays a game through and stops before a move that is not possible', () => {
  const steps = playThrough(['e4', 'd5', 'exd5', 'Qxd4', 'Nf3'])
  assert.equal(steps.length, 4)
  assert.deepEqual([steps[3].from, steps[3].to], ['e4', 'd5'])
  assert.equal(playThrough(['']).length, 1)
})

test('counts what was taken, and who is ahead', () => {
  const last = playThrough(['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qxg2', 'Bxg2']).at(-1)
  assert.deepEqual(captured(last), { byWhite: ['bQ', 'bP'], byBlack: ['wP', 'wP'], lead: 8 })
})

test('does not take a pawn that became a queen for a captured one', () => {
  const last = playThrough(['h4', 'g5', 'hxg5', 'h6', 'gxh6', 'a6', 'h7', 'a5', 'hxg8=Q']).at(-1)
  assert.deepEqual(captured(last), { byWhite: ['bN', 'bP', 'bP'], byBlack: [], lead: 13 })
})
