import assert from 'node:assert/strict'
import test from 'node:test'
import { fitForReading, measure } from './prepareImage.js'

test('shrinks photos to what the reader can use, and never enlarges them', () => {
  for (const [w, h] of [[3024, 4032], [6048, 8064], [4032, 3024], [1080, 9000]]) {
    const fit = fitForReading(w, h)
    assert.ok(Math.ceil(fit.width / 28) * Math.ceil(fit.height / 28) <= 4784)
    assert.ok(Math.max(fit.width, fit.height) <= 2576)
    assert.ok(Math.abs(fit.width / fit.height - w / h) < 0.01, 'keeps its shape')
  }
  assert.deepEqual(fitForReading(1000, 1300), { width: 1000, height: 1300 })
})

/** Dark strokes on paper; `soft` is how many pixels a stroke's edge takes to fade. */
function picture({ paper = 220, ink = 60, soft = 1 }) {
  const size = 160
  const data = new Uint8ClampedArray(size * size * 4)
  for (let i = 0; i < size * size; i += 1) {
    const toStroke = Math.abs(((i % size) % 20) - 10)
    const fade = Math.min(1, Math.max(0, (toStroke - 1) / soft))
    data.fill(ink + (paper - ink) * fade, i * 4, i * 4 + 3)
  }
  return { data, width: size, height: size }
}

test('tells crisp, blurred and dark photos apart', () => {
  const crisp = measure(picture({}))
  assert.ok(crisp.sharp > 0.6 && crisp.light > 200, JSON.stringify(crisp))
  assert.ok(measure(picture({ soft: 8 })).sharp < 0.4)
  assert.ok(measure(picture({ paper: 70, ink: 20 })).light < 90)
})
