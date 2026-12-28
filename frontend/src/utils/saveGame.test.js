import assert from 'node:assert/strict'
import test from 'node:test'
import { serverIdOf } from './ids.js'
import { discardGame, hasArrived, saveGame } from './saveGame.js'

/** Stands in for the browser's storage and the server, and notes what is asked of them. `answers` can be errors. */
function stores(answers = {}) {
  const calls = []
  const store = (where) =>
    new Proxy({}, {
      get: (_, name) => async (...args) => {
        calls.push([`${where}.${name}`, ...args])
        const answer = answers[`${where}.${name}`]
        if (answer instanceof Error) throw answer
        return answer
      },
    })
  return { calls, names: () => calls.map(([name]) => name).join(' '), browser: store('browser'), server: store('server') }
}
const GAME = {
  id: 'mjq3k2x1abcdefgh',
  draftId: 'mjq3k2x1abcdefgh',
  tournament: ' Club night ',
  section: '',
  round: '3',
  board: 'x',
  date: '',
  white: 'Amina',
  black: ' ',
  result: '1-0',
  moves: [{ san: 'e4' }, { san: 'e5' }],
  photoFile: 'photo',
  versions: ['a', 'b'],
}
const ID = serverIdOf(GAME.id)

test('sends everything at once, and then lets go of the copy here', async () => {
  const { calls, ...both } = stores({ 'browser.markSent': true })
  await saveGame(GAME, both)
  const sheet = {
    moves: ['e4', 'e5'],
    result: '1-0',
    white_name: 'Amina',
    black_name: null,
    event_name: 'Club night',
    section: null,
    round: 3,
    board: null,
    date: null,
  }
  assert.deepEqual(calls, [
    ['browser.markSent', GAME.id, ['a', 'b'], true],
    ['server.archiveGame', ID, sheet, { photo: 'photo', unsavedOnly: false }],
    ['browser.deleteGame', GAME.id, ['a', 'b']],
  ])
})

test('keeps the copy here if the server does not answer', async () => {
  const { names, ...both } = stores({ 'browser.markSent': true, 'server.archiveGame': new Error('no answer') })
  await assert.rejects(saveGame(GAME, both), /no answer/)
  assert.equal(names(), 'browser.markSent server.archiveGame server.getGame')
})

test('saves on the server, whatever happens to the copy here', async () => {
  const { names, ...both } = stores({ 'browser.markSent': new Error('full'), 'browser.deleteGame': new Error('full') })
  await saveGame(GAME, both)
  assert.equal(names(), 'browser.markSent server.archiveGame browser.deleteGame')
})

test('knows that a refused game was not saved', async () => {
  const refused = Object.assign(new Error('refused'), { status: 409 })
  const { calls, ...both } = stores({ 'browser.markSent': true, 'server.archiveGame': refused })
  await assert.rejects(saveGame(GAME, both), /refused/)
  assert.deepEqual(calls.at(-1), ['browser.markSent', GAME.id, ['a', 'b'], false])
  // But an earlier try may have arrived.
  const { calls: again, ...others } = stores({ 'browser.markSent': true, 'server.archiveGame': refused })
  await assert.rejects(saveGame({ ...GAME, sent: true }, others), /refused/)
  assert.equal(again.at(-1)[0], 'server.getGame')
})

test('does not save an older version than another tab has', async () => {
  const { names, ...both } = stores({ 'browser.markSent': false })
  await assert.rejects(saveGame(GAME, both), /another tab/)
  assert.equal(names(), 'browser.markSent')
})

test('does not save over what another device has saved, but over its own', async () => {
  for (const sent of [undefined, true]) {
    const { calls, ...both } = stores({ 'browser.markSent': true })
    await saveGame({ ...GAME, remote: true, sent }, both)
    assert.equal(calls[1][3].unsavedOnly, !sent)
  }
})

test('uses the id that an earlier version got from the server', async () => {
  const { calls, ...both } = stores({ 'browser.markSent': true })
  await saveGame({ ...GAME, serverId: 'from-the-server' }, both)
  assert.equal(calls[1][1], 'from-the-server')
})

test('discards a game that was never sent without asking the server', async () => {
  const { names, ...both } = stores({ 'browser.getGame': { version: 'a' } })
  assert.equal(await discardGame(GAME, both), false)
  assert.equal(names(), 'browser.getGame browser.deleteGame')
})

test('asks the server first about a game that it may have', async () => {
  for (const copy of [{ sent: 'a' }, { remote: true }, undefined]) {
    const { names, ...both } = stores({ 'browser.getGame': copy, 'server.discardGame': true })
    assert.equal(await discardGame(GAME, both), true)
    assert.equal(names(), 'browser.getGame server.discardGame browser.deleteGame')
  }
  const { names, ...both } = stores({ 'browser.getGame': { sent: 'a' }, 'server.discardGame': new Error('no answer') })
  await assert.rejects(discardGame(GAME, both), /no answer/)
  assert.equal(names(), 'browser.getGame server.discardGame')
})

test('works in this browser alone', async () => {
  const { names, browser } = stores()
  await saveGame(GAME, { browser })
  await discardGame(GAME, { browser })
  await discardGame({ ...GAME, draftId: undefined }, { browser })
  assert.equal(names(), 'browser.archiveGame browser.discardGame')
})

/** A PGN as the server writes it. */
const pgn = (black = '?', moves = '1. e4 e5') => `[Event "Club night"]
[Site "Community Center"]
[Date "????.??.??"]
[Round "3"]
[White "Amina"]
[Black "${black}"]
[Result "1-0"]

${moves} 1-0`

test('finds out whether a save has arrived whose answer got lost', async () => {
  const lost = { 'browser.markSent': true, 'server.archiveGame': new Error('no answer') }
  const save = (there) => saveGame(GAME, stores({ ...lost, 'server.getGame': there }))
  await save({ status: 'verified', pgn: pgn() })
  // An earlier version, one that is not saved yet, and no answer to this question either
  await assert.rejects(save({ status: 'verified', pgn: pgn('Bryan') }), /no answer/)
  await assert.rejects(save({ status: 'verified', pgn: pgn('?', '1. e4 c5') }), /no answer/)
  await assert.rejects(save({ status: 'needs_review', pgn: null }), /no answer/)
  await assert.rejects(save(new Error('offline')), /no answer/)
})

test('asks the server only about games that were sent', async () => {
  const { names, ...both } = stores({ 'server.getGame': { status: 'verified', pgn: pgn() } })
  assert.equal(await hasArrived(GAME, both), false)
  assert.equal(names(), '')
  assert.equal(await hasArrived({ ...GAME, sent: true }, both), true)
  assert.equal(await hasArrived({ ...GAME, sent: true }, { browser: both.browser }), false)
})
