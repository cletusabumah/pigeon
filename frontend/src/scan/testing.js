/** Made-up ink and sheets for the tests. */
import { CLASSES, LETTERS, packInk } from './ink.js'

/**
 * Ink that reads as `text`. Where a character is unclear, give the options in brackets, most
 * likely first: "[bh]3".
 */
export function drawInk(text) {
  const characters = [...text.matchAll(/\[(.+?)\]|(.)/g)].map((m) => m[1] ?? m[2])
  const slices = characters.length * 2 + 1
  const chance = new Float32Array(slices * CLASSES).fill(0.0005)
  for (let s = 0; s < slices; s += 1) chance[s * CLASSES] = s % 2 ? 0.02 : 0.97
  characters.forEach((options, i) => {
    ;[...options].forEach((letter, k) => {
      chance[(i * 2 + 1) * CLASSES + LETTERS.indexOf(letter) + 1] = options.length === 1 ? 0.95 : 0.55 - k * 0.15
    })
  })
  return packInk(chance, slices)
}

const PATCHES = [0.3, 0.7] // where the two patches are, as shares of the width of a box

/**
 * A photo of a sheet with two blocks of moves and a number in front of every row. Instead of
 * handwriting, a box gets two grey patches that say which text of the list it holds.
 * The lines between the rows start with number `firstLine`, counted from the top. With `fold`, the
 * sheet has a crease in the middle, and gets wider below it by that share of its width.
 */
export function drawSheet({ rows = 30, tilt = 0.02, header = 1, firstLine = 0, fold = 0, texts }) {
  const [width, height] = [1200, 1500]
  const gray = new Uint8Array(width * height).fill(214)
  const [left, top, wide, high] = [60, 90, 1080, 1320]
  const all = rows + header
  const paint = (u, v, size, level) => {
    const spread = (u - 0.5) * fold * Math.max(0, v - 0.5) * 2
    const x = Math.round(left + (u + spread) * wide + v * high * tilt - size / 2)
    const y = Math.round(top + v * high + (u - 0.5) * wide * tilt - size / 2)
    for (let j = y; j < y + size; j += 1) gray.fill(level, j * width + x, j * width + x + size)
  }
  const line = (u0, v0, u1, v1) => {
    for (let t = 0; t <= 1; t += 1 / 2000) paint(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t, 3, 60)
  }
  const columns = [0, 0.08, 0.29, 0.5, 0.58, 0.79, 1]
  for (let r = firstLine; r <= all; r += 1) line(0, r / all, 1, r / all)
  for (const u of columns) line(u, 0, u, 1)

  const fill = (column, row, text) => {
    const code = texts.indexOf(text)
    const [from, to] = columns.slice(column, column + 2)
    PATCHES.forEach((share, i) => {
      const digit = i ? code % 10 : Math.floor(code / 10)
      paint(from + (to - from) * share, (row + 0.5) / all, 17, 100 + digit * 10)
    })
  }
  return { picture: { gray, width, height }, fill, header, rows }
}

/** Reads the patches that drawSheet() makes, in a box from cutBox(). */
export function readPatches({ data, width, height }, texts) {
  const [tens, units] = PATCHES.map((share) => {
    let sum = 0
    for (let y = -2; y <= 2; y += 1) for (let x = -2; x <= 2; x += 1) sum += data[((height >> 1) + y) * width + Math.round(width * share) + x]
    return Math.round((sum / 25 - 100) / 10)
  })
  return drawInk((units < 10 && texts[tens * 10 + units]) || '')
}
