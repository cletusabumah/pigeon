import assert from 'node:assert/strict'
import test from 'node:test'
import { Chess } from 'chess.js'
import { keyAfter, legalMoves, play, squareName, startPosition } from './board.js'

const name = (m) => squareName(m.from) + squareName(m.to) + ' pnbrqk'[m.promotion].trim()

function perft(pos, depth) {
  if (!depth) return 1
  return legalMoves(pos).reduce((sum, m) => sum + perft(play(pos, m), depth - 1), 0)
}

test('counts the known number of positions from the start', () => {
  assert.equal(perft(startPosition(), 1), 20)
  assert.equal(perft(startPosition(), 2), 400)
  assert.equal(perft(startPosition(), 3), 8902)
  assert.equal(perft(startPosition(), 4), 197281)
})

test('agrees with chess.js on every move of random games', () => {
  let seed = 7
  const random = (n) => {
    seed = (seed * 48271) % 2147483647
    return seed % n
  }
  const seen = { castling: 0, enPassant: 0, promotion: 0 }
  for (let game = 0; game < 12; game += 1) {
    const chess = new Chess()
    let pos = startPosition()
    for (let ply = 0; ply < 160 && !chess.isGameOver(); ply += 1) {
      const theirs = chess.moves({ verbose: true })
      const found = legalMoves(pos)
      assert.deepEqual(found.map(name).sort(), theirs.map((m) => m.from + m.to + (m.promotion || '')).sort(), chess.fen())
      // Prefer the rare moves, or random games would hardly ever reach them.
      const rare = theirs.filter((m) => m.isEnPassant() || m.isPromotion() || m.isKingsideCastle() || m.isQueensideCastle())
      const pick = rare.length && random(2) ? rare[random(rare.length)] : theirs[random(theirs.length)]
      if (pick.isKingsideCastle() || pick.isQueensideCastle()) seen.castling += 1
      if (pick.isEnPassant()) seen.enPassant += 1
      if (pick.isPromotion()) seen.promotion += 1
      const mine = found.find((m) => name(m) === pick.from + pick.to + (pick.promotion || ''))
      assert.equal(mine.captured.toLowerCase(), pick.captured || '')
      pos = play(pos, mine)
      chess.move(pick)
    }
  }
  assert.ok(seen.castling && seen.enPassant && seen.promotion, JSON.stringify(seen))
})

test('recognises the same position reached by different move orders', () => {
  const find = (pos, n) => legalMoves(pos).find((m) => name(m) === n)
  const reach = (...names) => names.reduce((pos, n) => play(pos, find(pos, n)), startPosition())
  const one = reach('g1f3', 'g8f6')
  const two = reach('b1c3', 'g8f6')
  assert.equal(keyAfter(one, find(one, 'b1c3')), keyAfter(two, find(two, 'g1f3')))
  assert.notEqual(keyAfter(one, find(one, 'b1a3')), keyAfter(two, find(two, 'g1f3')))
})
