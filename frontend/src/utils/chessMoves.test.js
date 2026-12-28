import assert from 'node:assert/strict'
import test from 'node:test'
import { pgnToLocalGame, reviewToLocalGame } from './chessMoves.js'

const paste = (...headers) => pgnToLocalGame(`${headers.join('\n')}\n\n1. e4 e5`)

test('takes the date of a pasted game, however it is written', () => {
  const dateOf = (text) => paste(`[Date "${text}"]`).date
  assert.equal(dateOf('2026.12.28'), '2026-12-28')
  assert.equal(dateOf('2024.5.7'), '2024-05-07')
  assert.equal(dateOf('1970/01/01'), '1970-01-01')
  for (const text of ['2024.??.??', '2026.02.30', '0000.00.00', '17.05.2024', '?']) assert.equal(dateOf(text), '')
})

test('takes a result only if there is one', () => {
  const resultOf = (text) => paste(`[Result "${text}"]`).result
  for (const text of ['1-0', '0-1', '1/2-1/2', '*']) assert.equal(resultOf(text), text)
  for (const text of ['1/2', '½-½', '0.5-0.5']) assert.equal(resultOf(text), '1/2-1/2')
  assert.equal(resultOf('White won'), '*')
  assert.equal(paste().result, '*')
  assert.equal(reviewToLocalGame({ moves: [], header: { result: { value: '½' } } }).result, '1/2-1/2')
})
