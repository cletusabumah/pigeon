import assert from 'node:assert/strict'
import test from 'node:test'
import { serverIdOf } from './ids.js'
import { contentOf, discardGame, hasArrived, isFromHere, learn, saveGame, versionOf } from './saveGame.js'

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
}
const ID = serverIdOf(GAME.id)
const KNOWN = { draft: {}, versions: ['a', 'b'], sent: [contentOf(GAME)] }
GAME.known = KNOWN
/** How the browser answers if no other tab has changed the game. */
const NOTED = { 'browser.noteSent': KNOWN.sent }

test('sends everything at once, and then lets go of the copy here', async () => {
  const { calls, ...both } = stores(NOTED)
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
    ['browser.noteSent', GAME.id, KNOWN],
    ['server.archiveGame', ID, sheet, { photo: 'photo', unsavedOnly: false }],
    ['browser.deleteGame', GAME.id, KNOWN],
  ])
})

test('keeps the copy here if the server does not answer', async () => {
  const { names, ...both } = stores({ ...NOTED, 'server.archiveGame': new Error('no answer') })
  await assert.rejects(saveGame(GAME, both), /no answer/)
  assert.equal(names(), 'browser.noteSent server.archiveGame server.getGame')
})

test('saves on the server, whatever happens to the copy here', async () => {
  const { names, ...both } = stores({ 'browser.noteSent': new Error('full'), 'browser.deleteGame': new Error('full') })
  await saveGame(GAME, both)
  assert.equal(names(), 'browser.noteSent server.archiveGame browser.deleteGame')
})

test('does not save an older version than another tab has', async () => {
  const { names, ...both } = stores({ 'browser.noteSent': null })
  await assert.rejects(saveGame(GAME, both), /another tab/)
  assert.equal(names(), 'browser.noteSent')
})

test('uses the id that an earlier version got from the server', async () => {
  const { calls, ...both } = stores(NOTED)
  await saveGame({ ...GAME, serverId: 'from-the-server' }, both)
  assert.equal(calls[1][1], 'from-the-server')
})

test('discards a game that was never sent without asking the server', async () => {
  const { names, ...both } = stores({ 'browser.getGame': { version: 'a' } })
  assert.equal(await discardGame(GAME, both), false)
  assert.equal(names(), 'browser.getGame browser.deleteGame')
})

test('asks the server first about a game that it may have', async () => {
  for (const copy of [{ sent: ['a'] }, { remote: true }, undefined]) {
    const { names, ...both } = stores({ 'browser.getGame': copy, 'server.discardGame': true })
    assert.equal(await discardGame(GAME, both), true)
    assert.equal(names(), 'browser.getGame server.discardGame browser.deleteGame')
  }
  const { names, ...both } = stores({ 'browser.getGame': { sent: ['a'] }, 'server.discardGame': new Error('no answer') })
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

/** A game as the server has it. */
const onServer = (black = '?', moves = '1. e4 e5') => ({
  status: 'verified',
  pgn: `[Event "Club night"]
[Site "Community Center"]
[Date "????.??.??"]
[Round "3"]
[White "Amina"]
[Black "${black}"]
[Result "1-0"]

${moves} 1-0`,
})
const error = (status) => Object.assign(new Error('refused'), { status })

test('compares its game with the one in the archive', async () => {
  const ask = (there) => hasArrived(GAME, stores({ 'server.getGame': there }))
  assert.equal(await ask(onServer()), true)
  assert.equal(await ask(onServer('Bryan')), false)
  assert.equal(await ask(onServer('?', '1. e4 c5')), false)
  assert.equal(await ask({ status: 'needs_review', pgn: null }), false)
  assert.equal(await ask(error(404)), false)
  assert.equal(await ask(new Error('offline')), false)
})

test('tells its own version in the archive from one of another device', async () => {
  const ask = (there, known = KNOWN) => isFromHere(GAME, known, stores({ 'server.getGame': there }))
  assert.equal(await ask(onServer()), true)
  assert.equal(await ask(onServer('Bryan')), false)
  assert.equal(await ask(error(404)), false)
  assert.equal(await ask(new Error('offline')), true) // nobody knows, so it stays in Review
  assert.equal(await ask(onServer(), { ...KNOWN, sent: [] }), false)
})

test('finds out whether a save has arrived whose answer got lost', async () => {
  const save = (there) => {
    const { names, ...both } = stores({ ...NOTED, 'server.archiveGame': new Error('no answer'), 'server.getGame': there })
    return saveGame(GAME, both).then(names)
  }
  assert.equal(await save(onServer()), 'browser.noteSent server.archiveGame server.getGame browser.deleteGame')
  for (const there of [{ status: 'needs_review', pgn: null }, error(404), new Error('offline')]) await assert.rejects(save(there), /no answer/)
})

test('takes the place of an earlier version from here, but not of one from another device', async () => {
  const save = async (sent) => {
    const { calls, browser, server } = stores({ 'browser.noteSent': sent, 'server.getGame': onServer('Bryan') })
    // The server does not replace a version that the app has not seen.
    const archiveGame = async (...args) => {
      await server.archiveGame(...args)
      if (args[2].replaces !== onServer('Bryan').pgn) throw error(409)
    }
    await saveGame(GAME, { browser, server: { archiveGame, getGame: server.getGame } })
    return calls.map(([name]) => name).join(' ')
  }
  const earlier = contentOf({ ...GAME, black: 'Bryan' })
  assert.equal(await save([earlier, ...KNOWN.sent]), 'browser.noteSent server.archiveGame server.getGame server.archiveGame browser.deleteGame')
  await assert.rejects(save(KNOWN.sent), /refused/)
})

test('saves a game that the server has read only while it is waiting there', async () => {
  for (const remote of [true, undefined]) {
    const { calls, ...both } = stores(NOTED)
    await saveGame({ ...GAME, remote }, both)
    assert.equal(calls[1][3].unsavedOnly, Boolean(remote))
  }
})

test('learns what other tabs have done', () => {
  const draft = { white: 'Amina', version: 'a' }
  const known = learn({ versions: [], sent: [] }, { draft })
  assert.deepEqual(known, { draft, versions: ['a'], sent: [] })
  assert.equal(learn(known, { draft: { ...draft } }), known)
  const later = { white: 'Aminata', version: 'b' }
  const now = learn(known, { draft: later, sent: ['x'] })
  assert.deepEqual([now.draft, now.versions.includes('b'), now.sent], [later, true, ['x']])
  // Only the note that it was sent is new. The latest correction from here may not be stored yet.
  assert.equal(learn(now, { draft, sent: ['x', 'y'] }).draft, later)
})

test('notices corrections of an earlier version of Pigeon by what they say', () => {
  const draft = { white: 'Amina', moves: [{ san: 'e4', ink: { a: 1 } }] }
  assert.equal(versionOf(draft), versionOf({ ...draft, moves: [{ san: 'e4', ink: { a: 2 } }] }))
  assert.notEqual(versionOf(draft), versionOf({ ...draft, white: 'Aminata' }))
})
