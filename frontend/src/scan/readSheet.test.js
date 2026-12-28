import assert from 'node:assert/strict'
import test, { afterEach } from 'node:test'
import { readSheet, toCells } from './readSheet.js'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

const ANSWER = {
  sheet: 'readable', event: 'Test Open', site: null, section: null, round: '3', board: null, date: '2026-03-14',
  white: 'Player A', black: 'Player B', result: '1-0',
  rows: [{ n: 1, w: 'e4', b: 'e5' }, { n: 2, w: 'Nf3', b: 'Nc6' }],
  doubts: [{ n: 2, side: 'b', alts: ['Ne6'] }],
}

/** Claude's event stream for an answer, cut into chunks at awkward places. */
function stream(answer, { stop = 'end_turn', chunk = 7 } = {}) {
  const events = [
    { type: 'message_start', message: {} },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'abc' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'ping' },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    ...JSON.stringify(answer).match(/.{1,40}/gs).map((text) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text } })),
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: stop }, usage: {} },
    { type: 'message_stop' },
  ]
  const bytes = new TextEncoder().encode(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''))
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += chunk) controller.enqueue(bytes.slice(i, i + chunk))
      controller.close()
    },
  })
}

const scan = (response, onProgress) => {
  globalThis.fetch = async () => response
  return readSheet(new Blob(['x']), { url: 'https://scan.example', code: 'c', onProgress })
}

test('puts the streamed answer back together, whatever the chunks', async () => {
  for (const chunk of [1, 7, 4096]) {
    const progress = []
    assert.deepEqual(await scan(new Response(stream({ ...ANSWER, white: 'Zoë Müller' }, { chunk })), (n) => progress.push(n)), { ...ANSWER, white: 'Zoë Müller' })
    assert.deepEqual(progress, [1, 2])
  }
})

test('turns every way a scan can go wrong into a message', async () => {
  await assert.rejects(scan(new Response(stream(ANSWER, { stop: 'max_tokens' }))), /did not finish/)
  await assert.rejects(scan(new Response(stream({ ...ANSWER, sheet: 'not_a_scoresheet', rows: [] }))), /not look like/)
  await assert.rejects(scan(new Response(stream({ ...ANSWER, rows: [{ n: 1, w: '', b: '' }] }))), /could not be read/)
  await assert.rejects(scan(new Response('data: {"type":"error","error":{"type":"overloaded_error"}}\n\n')), /stopped halfway/)
  await assert.rejects(scan(new Response('<html>bad gateway</html>', { status: 502 })), /not working/)
  await assert.rejects(scan(Response.json({ code: 'access', message: 'That access code is not right.' }, { status: 401 })), { code: 'access' })
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
  await assert.rejects(readSheet(new Blob(), { url: '', code: '' }), /Could not reach/)
})

test('keeps every move in its place around empty and missing boxes', () => {
  const { first, cells } = toCells({
    rows: [{ n: 1, w: 'e4', b: '' }, { n: 3, w: 'Bb5', b: 'a6' }, { n: 4, w: 'Ba4', b: '' }, { n: 5, w: '', b: '' }],
    doubts: [{ n: 3, side: 'b', alts: ['a5', 'a6', ''] }, { n: 9, side: 'w', alts: ['Kh1'] }],
  })
  assert.equal(first, 1)
  assert.deepEqual(cells.map((c) => c.raw), ['e4', '', '', '', 'Bb5', 'a6', 'Ba4'])
  assert.deepEqual(cells[5], { raw: 'a6', unsure: true, alts: ['a5'] })
})

test('knows when a sheet continues an earlier one', () => {
  const { first, cells } = toCells({ rows: [{ n: 41, w: 'Kf2', b: 'Kg7' }], doubts: [] })
  assert.equal(first, 41)
  assert.deepEqual(cells, [{ raw: 'Kf2' }, { raw: 'Kg7' }])
})
