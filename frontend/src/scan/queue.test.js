import assert from 'node:assert/strict'
import test from 'node:test'
import { readAnyWayUp, readInTurn } from './queue.js'

/** Reads the photos a, b and c, and changes the list while the first one is being read. */
async function readWhile(change) {
  const photos = ['a', 'b', 'c'].map((id) => ({ id, turns: 0, status: 'pending' }))
  const read = []
  const count = await readInTurn(['a', 'b', 'c'], (id) => photos.find((p) => p.id === id), async (photo) => {
    if (photo.id === 'a') change(photos)
    read.push(`${photo.id}${photo.turns}`)
    return true
  })
  return { read, count }
}

test('a photo that is removed while it waits is not read', async () => {
  assert.deepEqual(await readWhile((photos) => photos.splice(1, 1)), { read: ['a0', 'c0'], count: 2 })
})

test('a photo that is turned while it waits is read the new way round', async () => {
  assert.deepEqual((await readWhile((photos) => (photos[1] = { ...photos[1], turns: 1 }))).read, ['a0', 'b1', 'c0'])
})

test('leaves out photos that were read before, and carries on after a failure', async () => {
  const photos = [{ id: 'a', status: 'ok' }, { id: 'b', status: 'failed' }, { id: 'c', status: 'pending' }]
  const read = []
  const count = await readInTurn(['a', 'b', 'c'], (id) => photos.find((p) => p.id === id), async ({ id }) => read.push(id) > 1)
  assert.deepEqual([read, count], [['b', 'c'], 1])
})

test('turns a photo until there is a game to be seen', async () => {
  const unreadable = Object.assign(new Error('nothing there'), { code: 'unreadable' })
  const tried = []
  const readable = (upright) => async (turns) => {
    tried.push(turns)
    if (turns !== upright) throw unreadable
    return 'game'
  }
  assert.deepEqual(await readAnyWayUp(1, readable(0)), { game: 'game', turns: 0 })
  assert.deepEqual(tried, [1, 2, 0])
  await assert.rejects(readAnyWayUp(0, readable(9)), unreadable)
})

test('stops turning a photo when the problem is something else', async () => {
  for (const failsAt of [1, 2]) {
    let count = 0
    const read = async () => {
      count += 1
      throw count === failsAt ? new Error('no connection') : Object.assign(new Error('nothing there'), { code: 'unreadable' })
    }
    await assert.rejects(readAnyWayUp(0, read), /no connection/)
    assert.equal(count, failsAt)
  }
})
