/**
 * Pigeon's scan service: takes one photo of a scoresheet and streams back what Claude reads.
 *
 * It exists because GitHub Pages can only serve files. An API key in the page would be
 * public, so the key lives here, and so do the prompt and the model: callers can only send
 * a photo, which keeps the key from being used for anything else.
 */
import { Buffer } from 'node:buffer'
import { SCHEMA, SYSTEM } from './prompt.js'

const API = 'https://api.anthropic.com/v1/messages'
const MAX_PHOTO = 5 * 1024 * 1024
// Covers the answer (about 1,500 tokens for a long game) plus the model's thinking, and caps
// what one scan can cost.
const MAX_TOKENS = 16000

function corsFor(request, env) {
  const origin = request.headers.get('origin')
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim())
  if (!allowed.includes(origin)) return null
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type, x-scan-code',
    'access-control-max-age': '86400',
    vary: 'origin',
  }
}

/** Compares without revealing, through timing, how much of the code was right. */
async function sameText(a, b) {
  const digest = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  const [x, y] = await Promise.all([digest(a), digest(b)])
  return x.reduce((diff, byte, i) => diff | (byte ^ y[i]), 0) === 0
}

function explainFailure(status, detail) {
  if (/credit balance/i.test(detail)) return 'The scan service has run out of API credit.'
  if (status === 401 || status === 403) return 'The scan service has no valid API key.'
  if (status === 429 || status >= 500) return 'The reader is busy right now. Try again in a minute.'
  return 'The reader could not work with this photo.'
}

export default {
  async fetch(request, env) {
    const cors = corsFor(request, env)
    const fail = (status, code, message) => Response.json({ code, message }, { status, headers: cors ?? {} })

    if (!cors) return fail(403, 'origin', 'This site is not allowed to use the scan service.')
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (new URL(request.url).pathname !== '/scan') return fail(404, 'path', 'Not found.')
    if (request.method !== 'POST') return fail(405, 'method', 'Send the photo with POST.')
    if (!env.ANTHROPIC_API_KEY || !env.SCAN_CODE) {
      return fail(503, 'setup', 'The scan service is missing its API key or access code.')
    }
    if (env.LIMITER) {
      const { success } = await env.LIMITER.limit({ key: request.headers.get('cf-connecting-ip') || 'unknown' })
      if (!success) return fail(429, 'busy', 'That was a lot of scans at once. Wait a minute and try again.')
    }
    if (!(await sameText(request.headers.get('x-scan-code') || '', env.SCAN_CODE))) {
      return fail(401, 'access', 'That access code is not right.')
    }

    if (Number(request.headers.get('content-length')) > MAX_PHOTO) return fail(413, 'size', 'This photo is too large.')
    const photo = Buffer.from(await request.arrayBuffer())
    if (photo.length > MAX_PHOTO) return fail(413, 'size', 'This photo is too large.')
    if (photo[0] !== 0xff || photo[1] !== 0xd8) return fail(415, 'format', 'The photo has to be a JPEG.')

    const upstream = await fetch(API, {
      method: 'POST',
      headers: {
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2026-10-21',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: env.MODEL || 'claude-opus-5-6',
        max_tokens: MAX_TOKENS,
        stream: true,
        output_config: { effort: env.EFFORT || 'medium', format: { type: 'json_schema', schema: SCHEMA } },
        system: SYSTEM,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: photo.toString('base64') } },
              { type: 'text', text: 'Transcribe this scoresheet.' },
            ],
          },
        ],
      }),
    })
    if (!upstream.ok) {
      const detail = await upstream.text()
      console.error('Claude API', upstream.status, detail.slice(0, 500))
      return fail(502, 'reader', explainFailure(upstream.status, detail))
    }
    // Passed straight through: the page shows progress as it arrives, and a long read does
    // not run into a browser's limit on silent connections.
    return new Response(upstream.body, {
      headers: { ...cors, 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
    })
  },
}
