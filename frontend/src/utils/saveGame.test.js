import assert from 'node:assert/strict'
import test from 'node:test'
import { discardUnlessSaved, saveGame } from './saveGame.js'

/** Saves a game again and again until it works. The calls in `failing` fail the first time. */
async function saveUntilDone(game, ...failing) {
  const calls = []
  const call = (name, result) => async (...args) => {
    calls.push(name)
    const i = failing.indexOf(name)
    if (i < 0) return result ?? args
    failing.splice(i, 1)
    throw new Error(`${name} failed`)
  }
  const api = {
    createGame: call('createGame', { id: 'new' }),
    upload: call('upload'),
    updateMoves: call('updateMoves'),
    verifyGame: call('verifyGame'),
  }
  for (;;) {
    try {
      await saveGame(game, api, (done) => (game = { ...game, ...done }))
      return calls.join(' ')
    } catch (error) {
      if (!/failed$/.test(error.message)) throw error
    }
  }
}
const GAME = { result: '1-0', moves: [{ san: 'e4' }], photoFile: 'photo' }

test('saves a new game with its photo', async () => {
  assert.equal(await saveUntilDone(GAME), 'createGame upload updateMoves verifyGame')
})

test('sends the photo again if that failed, but makes no second game', async () => {
  assert.equal(await saveUntilDone(GAME, 'upload'), 'createGame upload upload updateMoves verifyGame')
})

test('sends the photo only once if a later step failed', async () => {
  assert.equal(await saveUntilDone(GAME, 'updateMoves', 'verifyGame'), 'createGame upload updateMoves updateMoves verifyGame updateMoves verifyGame')
})

test('discards a game only if it is not in the archive yet', async () => {
  const deleted = []
  const status = { open: 'needs_review', saved: 'verified' }
  const api = { getGame: async (id) => status[id] && { status: status[id] }, deleteGame: async (id) => deleted.push(id) }
  assert.equal(await discardUnlessSaved('open', api), false)
  assert.equal(await discardUnlessSaved('saved', api), true)
  assert.equal(await discardUnlessSaved('gone', api), false)
  assert.deepEqual(deleted, ['open', 'gone'])
})
