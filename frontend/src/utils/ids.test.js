import assert from 'node:assert/strict'
import test from 'node:test'
import { madeAt, newId, serverIdOf } from './ids.js'

test('gives the server the same id every time, and another one for something else', () => {
  const ids = Array.from({ length: 500 }, newId)
  const forServer = ids.map(serverIdOf)
  assert.deepEqual(forServer, ids.map(serverIdOf))
  assert.equal(new Set(forServer).size, 500)
  for (const id of forServer) assert.match(id, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
})

test('keeps the ids that came from the server', () => {
  const id = '303669c3-51d8-4e67-acbd-bcd24c79baef'
  assert.equal(serverIdOf(id), id)
})

test('knows when an id was made', () => {
  assert.ok(Math.abs(madeAt(newId()) - Date.now()) < 1000)
})
