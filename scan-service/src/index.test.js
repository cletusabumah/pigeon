import assert from 'node:assert/strict'
import test, { afterEach, beforeEach } from 'node:test'
import worker from './index.js'

const SITE = 'https://cletusabumah.github.io'
const ENV = { ANTHROPIC_API_KEY: 'key-for-tests', SCAN_CODE: 'open sesame', ALLOWED_ORIGINS: `${SITE}, http://localhost:5173` }
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])

const realFetch = globalThis.fetch
let sent
let reply
beforeEach(() => {
  sent = []
  reply = () => new Response('event: message_stop\ndata: {}\n\n')
  globalThis.fetch = async (url, init) => {
    sent.push({ url, ...init, body: JSON.parse(init.body) })
    return reply()
  }
})
afterEach(() => {
  globalThis.fetch = realFetch
})

function scan({ headers = {}, body = JPEG, env = ENV, method = 'POST', path = '/scan' } = {}) {
  const all = { origin: SITE, 'x-scan-code': 'open sesame', 'content-type': 'image/jpeg', ...headers }
  return worker.fetch(new Request(`https://scan.example${path}`, { method, headers: all, body: method === 'POST' ? body : undefined }), env)
}

test('sends the photo to Claude and streams the answer back', async () => {
  const res = await scan()
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('access-control-allow-origin'), SITE)
  assert.match(await res.text(), /message_stop/)
  const [{ url, headers, body }] = sent
  assert.equal(url, 'https://api.anthropic.com/v1/messages')
  assert.equal(headers['x-api-key'], 'key-for-tests')
  assert.equal(body.messages[0].content[0].source.data, Buffer.from(JPEG).toString('base64'))
  assert.equal(body.output_config.format.type, 'json_schema')
})

test('never calls Claude for a request it should refuse', async () => {
  const cases = [
    [{ headers: { origin: 'https://elsewhere.example' } }, 403],
    [{ headers: { 'x-scan-code': 'wrong' } }, 401],
    [{ headers: { 'x-scan-code': '' } }, 401],
    [{ method: 'GET' }, 405],
    [{ path: '/v1/messages' }, 404],
    [{ body: new TextEncoder().encode('{"prompt":"write my essay"}') }, 415],
    [{ body: new Uint8Array(6 * 1024 * 1024).fill(0xff) }, 413],
    [{ env: { ...ENV, SCAN_CODE: undefined } }, 503],
    [{ env: { ...ENV, LIMITER: { limit: async () => ({ success: false }) } } }, 429],
  ]
  for (const [request, status] of cases) {
    const res = await scan(request)
    assert.equal(res.status, status, JSON.stringify(request).slice(0, 80))
    assert.ok((await res.json()).message)
  }
  assert.equal(sent.length, 0)
})

test("answers the browser's preflight request", async () => {
  const res = await scan({ method: 'OPTIONS' })
  assert.equal(res.status, 204)
  assert.match(res.headers.get('access-control-allow-headers'), /x-scan-code/)
})

test('explains failures without leaking what the API said', async () => {
  const failures = [
    [401, 'invalid x-api-key', /API key/],
    [400, 'Your credit balance is too low to access the Anthropic API', /credit/],
    [529, 'Overloaded', /busy/],
    [400, 'Could not process image', /photo/],
  ]
  const { error } = console
  console.error = () => {}
  for (const [status, message, expected] of failures) {
    reply = () => Response.json({ type: 'error', error: { message } }, { status })
    const res = await scan()
    assert.equal(res.status, 502)
    const body = await res.json()
    assert.match(body.message, expected)
    assert.ok(!body.message.includes(message))
  }
  console.error = error
})
