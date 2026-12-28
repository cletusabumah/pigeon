/** Talks to the scan service (see /scan-service) and turns its answer into moves to check. */

/** Collects the answer from Claude's event stream, reporting how many rows have been read. */
async function collect(stream, onProgress) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let text = ''
  let rows = 0
  let ending = null

  const handle = (event) => {
    if (event.type === 'error') throw new Error('The reader stopped halfway. Try again in a minute.')
    // The answer is in the last text block; anything before it is not final.
    if (event.type === 'content_block_start' && event.content_block.type === 'text') text = ''
    if (event.type === 'message_delta') ending = event.delta.stop_reason ?? ending
    if (event.delta?.type !== 'text_delta') return
    text += event.delta.text
    const found = text.split('"doubts"')[0].match(/"n":\s*\d+/g)?.length ?? 0
    if (found > rows) onProgress((rows = found))
  }

  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new Error('The connection dropped before the sheet was read. Try again.')
    })
    buffer += done ? '\n' : decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()
    for (const line of lines) if (line.startsWith('data:')) handle(JSON.parse(line.slice(5)))
    if (done) break
  }
  if (ending === 'refusal') throw new Error('The reader would not work with this photo. Try another one.')
  if (ending !== 'end_turn') throw new Error('The reader did not finish this sheet. Try again.')
  return JSON.parse(text)
}

/**
 * @param {Blob} photo  a JPEG from prepareImage()
 * @returns {Promise<object>} the answer in the shape of SCHEMA in scan-service/src/prompt.js
 */
export async function readSheet(photo, { url, code, onProgress = () => {} }) {
  const headers = { 'content-type': 'image/jpeg', 'x-scan-code': code }
  let response
  try {
    response = await fetch(`${url}/scan`, { method: 'POST', headers, body: photo })
  } catch {
    throw new Error('Could not reach the scan service. Check your connection and try again.')
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}))
    throw Object.assign(new Error(problem.message || 'The scan service is not working right now.'), { code: problem.code })
  }
  const answer = await collect(response.body, onProgress)
  if (answer.sheet === 'not_a_scoresheet') throw new Error('This does not look like a chess scoresheet.')
  if (answer.sheet !== 'readable' || !answer.rows.some((r) => r.w || r.b)) {
    throw new Error('The moves could not be read. Try a sharper, closer photo in good light.')
  }
  return answer
}

/**
 * One entry per move in playing order, ready for reconstructGame(). Empty boxes stay in the
 * list, so that everything after them keeps its place.
 * @returns {{ first: number, cells: Array<{raw: string, alts?: string[], unsure?: boolean}> }}
 *   `first` is the number of the first move on this sheet (more than 1 on a second page).
 */
export function toCells({ rows, doubts }) {
  const numbered = rows.filter((r) => r.n >= 1 && r.n <= 300 && (r.w || r.b))
  const first = Math.min(...numbered.map((r) => r.n))
  const place = (n, side) => (n - first) * 2 + (side === 'b' ? 1 : 0)
  const cells = []
  for (const { n, w, b } of numbered) {
    cells[place(n, 'w')] = { raw: w.trim() }
    cells[place(n, 'b')] = { raw: b.trim() }
  }
  const all = Array.from(cells, (c) => c ?? { raw: '' })
  while (all.length && !all.at(-1).raw) all.pop()
  for (const { n, side, alts } of doubts) {
    const cell = all[place(n, side)]
    if (cell) Object.assign(cell, { unsure: true, alts: alts.map((a) => a.trim()).filter((a) => a && a !== cell.raw) })
  }
  return { first, cells: all }
}
