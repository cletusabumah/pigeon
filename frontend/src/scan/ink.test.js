import assert from 'node:assert/strict'
import test from 'node:test'
import { legalMoves, squareName, startPosition } from './board.js'
import { CLASSES, inkCost, LETTERS, packInk, readText, textCost } from './ink.js'
import { drawInk } from './testing.js'

test('reads the most likely text', () => {
  assert.equal(readText(drawInk('Nf3')), 'Nf3')
  assert.equal(readText(drawInk('[bh]3')), 'b3')
  assert.equal(readText(drawInk('')), '')
})

test('adds up every way to spread a text over the slices', () => {
  let seed = 7
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const slices = 5
  const chance = Float32Array.from({ length: slices * CLASSES }, () => random() ** 3 + 0.01)
  const ink = packInk(chance, slices)
  // By brute force: every sequence of "nothing", a and b that reads as the text.
  const [a, b] = ['a', 'b'].map((letter) => LETTERS.indexOf(letter) + 1)
  const sums = {}
  for (let n = 0; n < 3 ** slices; n += 1) {
    const path = Array.from({ length: slices }, (_, s) => [0, a, b][Math.floor(n / 3 ** s) % 3])
    const text = path.filter((c, s) => c && c !== path[s - 1]).map((c) => LETTERS[c - 1]).join('')
    const likely = path.reduce((product, c, s) => product * Math.exp(-ink.odds[s * CLASSES + c] / 20), 1)
    sums[text] = (sums[text] ?? 0) + likely
  }
  for (const text of ['', 'a', 'ab', 'aa', 'bab']) {
    assert.ok(Math.abs(textCost(ink, text) - Math.max(0, -Math.log(sums[text]))) < 1e-6, text)
  }
})

test('knows the shorthand players use', () => {
  const find = (from, to) => legalMoves(startPosition()).find((m) => squareName(m.from) === from && squareName(m.to) === to)
  const knight = find('g1', 'f3')
  assert.ok(inkCost(drawInk('Nf3'), knight) < 0.5)
  assert.ok(inkCost(drawInk('Ngf3'), knight) < 3)
  assert.ok(inkCost(drawInk('Nh3'), knight) > 5)
  const capture = { piece: 'N', from: 0x25, to: 0x44, captured: 'B', promotion: 0 }
  for (const text of ['Nxe5', 'Ne5', 'NxB', 'NxBe5', 'Nxe']) assert.ok(inkCost(drawInk(text), capture) < 4, text)
  const promotion = { piece: 'P', from: 0x64, to: 0x74, captured: '', promotion: 5 }
  for (const text of ['e8Q', 'e8=Q', 'e8']) assert.ok(inkCost(drawInk(text), promotion) < 2, text)
})
