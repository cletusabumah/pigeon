import assert from 'node:assert/strict'
import test from 'node:test'
import { reconstructGame } from './reconstruct.js'
import { drawInk } from './testing.js'

// Fischer - Spassky, Reykjavik 1972, game 6
const GAME = (
  'c4 e6 Nf3 d5 d4 Nf6 Nc3 Be7 Bg5 O-O e3 h6 Bh4 b6 cxd5 Nxd5 Bxe7 Qxe7 Nxd5 exd5 Rc1 Be6 Qa4 c5 Qa3 Rc8 ' +
  'Bb5 a6 dxc5 bxc5 O-O Ra7 Be2 Nd7 Nd4 Qf8 Nxe6 fxe6 e4 d4 f4 Qe7 e5 Rb8 Bc4 Kh8 Qh3 Nf8 b3 a5 f5 exf5'
).split(' ')

/** Reads the game with some cells replaced: { 8: 'Bq5' } means the ninth move was read as Bq5. */
const read = (changes = {}) => GAME.map((san, i) => ({ raw: changes[i] ?? san }))
const sans = (moves) => moves.map((m) => m.san)
const notOk = (moves) => moves.flatMap((m, i) => (m.status === 'ok' ? [] : [`${i}:${m.status}`]))

test('a sheet that was read perfectly comes back as it is', () => {
  const moves = reconstructGame(read())
  assert.deepEqual(sans(moves), GAME)
  assert.deepEqual(notOk(moves), [])
})

test('one unreadable move is repaired without disturbing the rest', () => {
  const moves = reconstructGame(read({ 8: 'Bq5' }))
  assert.deepEqual(sans(moves), GAME)
  assert.deepEqual(notOk(moves), ['8:fixed'])
  assert.equal(moves[8].raw, 'Bq5')
})

test('several misreads on one sheet are repaired together', () => {
  const moves = reconstructGame(read({ 6: 'Ne3', 26: 'Bh5', 38: 'c4' }))
  assert.deepEqual(sans(moves), GAME)
})

test('a misread that is itself a legal move is caught when a later move contradicts it', () => {
  // 4...Bd7 is legal until 9.Bxe7 takes something on e7, and 12...a5 until 15.dxc5.
  const moves = reconstructGame(read({ 7: 'Bd7', 23: 'a5' }))
  assert.deepEqual(sans(moves), GAME)
  assert.deepEqual(notOk(moves), ['7:fixed', '23:fixed'])
})

test('understands the shorthand players use', () => {
  const written = { 9: '0-0', 14: 'cd', 15: 'NxP', 16: 'BxB', 17: 'QxB', 18: 'NxNd5', 19: 'ed5', 30: 'OO', 37: 'fxN', 51: 'exP' }
  const moves = reconstructGame(read(written))
  assert.deepEqual(sans(moves), GAME)
  assert.deepEqual(notOk(moves), [])
})

test('says which readings are no legal move', () => {
  // Bq5 does not exist and nothing can reach h5, but 4...Bd7 is only the wrong move.
  const moves = reconstructGame(read({ 7: 'Bd7', 8: 'Bq5', 26: 'Bh5' }))
  assert.deepEqual(moves.flatMap((m, i) => (m.illegal ? [i] : [])), [8, 26])
  // Shorthand is fine, and so are an "x" too many and a move that two pieces could make.
  const written = reconstructGame(read({ 2: 'Nxf3', 9: '0-0', 14: 'cd', 15: 'NxP', 30: 'OO', 37: 'fxN' }))
  assert.deepEqual(written.filter((m) => m.illegal), [])
  const either = reconstructGame(['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'e3', 'Nd7'].map((raw) => ({ raw })))
  assert.equal(either[7].illegal, false)
  // Also where nothing fits and the player has to answer first
  const stuck = reconstructGame(['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#', 'Rxh2'].map((raw) => ({ raw, locked: raw === 'Rxh2' ? undefined : raw })))
  assert.deepEqual([stuck[7]?.status, stuck[7]?.illegal], ['problem', true])
})

test("uses the reader's other readings", () => {
  const cells = read({ 12: 'Kf8' })
  cells[12].alts = ['Bh4']
  assert.deepEqual(sans(reconstructGame(cells)), GAME)
})

test('notices a move that was never written down', () => {
  const cells = read()
  cells.splice(21, 1)
  const moves = reconstructGame(cells)
  assert.equal(moves.length, GAME.length)
  assert.deepEqual(moves.map((m, i) => (m.missing ? i : -1)).filter((i) => i >= 0), [21])
  assert.equal(moves[21].status, 'problem')
  assert.deepEqual(sans(moves).slice(22), GAME.slice(22))
})

test('an unread move does not cast doubt on the moves around it', () => {
  // The bishop goes to b5 and the queen to h3 whichever move 13.Qa3 was.
  const moves = reconstructGame(read({ 24: '' }))
  assert.deepEqual(notOk(moves), ['24:problem'])
  assert.ok(moves[24].suggestions.includes('Qa3'), moves[24].suggestions.join())
})

test('does not suggest moves for a box that nothing gives away', () => {
  const [, , last] = reconstructGame([{ raw: 'e4' }, { raw: 'e5' }, { raw: '', missing: true }])
  assert.equal(last.status, 'problem')
  assert.deepEqual(last.suggestions, [])
})

test('asks which piece moved when the sheet does not say and the game does not tell', () => {
  const moves = reconstructGame(['d4', 'Nf6', 'c4', 'd6', 'Nc3', 'Nd7'].map((raw) => ({ raw })))
  assert.equal(moves[5].status, 'problem')
  assert.deepEqual(moves[5].suggestions.slice(0, 2).sort(), ['Nbd7', 'Nfd7'])
  // Later play settles it: the other knight is still on f6.
  const later = reconstructGame(['d4', 'Nf6', 'c4', 'd6', 'Nc3', 'Nd7', 'e4', 'Nxe4'].map((raw) => ({ raw })))
  assert.equal(later[5].san, 'Nbd7')
  assert.equal(later[5].status, 'ok')
})

test('takes a confirmed move as fact and re-reads the others around it', () => {
  const cells = read({ 0: 'e4' }) // a plausible first move, but not the one that was played
  cells[0].locked = 'c4'
  const moves = reconstructGame(cells)
  assert.deepEqual(sans(moves), GAME)
  assert.equal(moves[0].status, 'ok')
})

test('says so when a confirmed move is impossible', () => {
  const cells = read()
  cells[4].locked = 'Ka8'
  const moves = reconstructGame(cells)
  assert.equal(moves[4].status, 'problem')
  assert.ok(moves.slice(5).every((m) => m.status === 'pending'))
})

test('stops and asks instead of inventing a long run of missing moves', () => {
  const blank = Array.from({ length: 10 }, (_, i) => [20 + i, ''])
  const moves = reconstructGame(read(Object.fromEntries(blank)))
  assert.deepEqual(sans(moves).slice(0, 20), GAME.slice(0, 20))
  assert.equal(moves[20].status, 'problem')
  assert.ok(moves.slice(21).every((m) => m.status === 'pending'))
})

test('handles an empty sheet', () => {
  assert.deepEqual(reconstructGame([]), [])
})

/** The same game as ink. { 6: 'N[ec]3' } means that the c of the seventh move looks more like an e. */
const inked = (changes = {}) =>
  GAME.map((san, i) => {
    const text = changes[i] ?? san
    return { raw: text.replace(/\[(.).*?\]/g, '$1'), ink: drawInk(text) }
  })

test('finds the game in ink that leaves some letters open', () => {
  const unclear = { 2: 'N[ef]3', 6: 'N[ec]3', 13: '[6b][56]', 14: '[ec]xd5', 26: 'B[hb]5', 29: '[hb]xc5', 38: '[ce]4', 45: 'K[bh]8' }
  const moves = reconstructGame(inked(unclear))
  assert.deepEqual(sans(moves), GAME)
  assert.ok(moves.every((m) => m.status !== 'problem'))
})

test('goes by what people play when the ink fits two moves', () => {
  const read = (last) => reconstructGame(['e4', 'e5', 'Nf3', last].map((text) => ({ raw: text, ink: drawInk(text) }))).at(-1)
  assert.equal(read('N[ac]6').san, 'Nc6')
  const close = read('[df]6') // both are played, d6 more often
  assert.equal(close.san, 'd6')
  assert.notEqual(close.status, 'ok')
  assert.ok(close.suggestions.includes('f6'))
})

test('keeps following the game past a box that says something else', () => {
  const moves = reconstructGame(inked({ 33: 'Nb4' }))
  assert.deepEqual(sans(moves), GAME)
  assert.equal(moves[33].status, 'unsure')
})

test('leaves out what was noted after the last move', () => {
  const notes = (...texts) => texts.map((text) => (text ? { raw: text, ink: drawInk(text) } : { raw: '' }))
  for (const words of [['exbh5'], ['BbaK', '', 'Re5N5'], ['', '8'], ['K', 'K']]) {
    assert.deepEqual(sans(reconstructGame([...inked(), ...notes(...words)])), GAME, words.join())
  }
  // These could be a last move that is hard to read or wrong, so the player has to decide.
  for (const word of ['Qc', 'Nh7']) assert.equal(reconstructGame([...inked(), ...notes(word)]).length, GAME.length + 1, word)
})

test('marks a last move that does not fit the ink well, because no later move confirms it', () => {
  const read = (last) => reconstructGame([...inked(), { raw: last, ink: drawInk(last) }]).at(-1)
  assert.deepEqual(['Rxf5', 'Rf5', 'Rfx'].map((last) => read(last).san), ['Rxf5', 'Rxf5', 'Rxf5'])
  assert.deepEqual(['Rxf5', 'Rf5', 'Rfx'].map((last) => read(last).status), ['ok', 'ok', 'unsure'])
})

test('keeps every box once the player has begun to correct the game', () => {
  const cells = inked()
  cells[0].locked = 'c4'
  assert.equal(reconstructGame([...cells, { raw: 'exbh5', ink: drawInk('exbh5') }]).length, GAME.length + 1)
})

test('does not make up a game from boxes in the wrong order', () => {
  const cells = inked()
  const moves = reconstructGame([...cells.slice(0, 10), ...cells.slice(10).reverse()])
  assert.deepEqual(sans(moves).slice(0, 10), GAME.slice(0, 10))
  assert.ok(moves.some((m) => m.status === 'pending'))
})
