import assert from 'node:assert/strict'
import test from 'node:test'
import { findTable } from './findTable.js'
import { findNumbering, readPicture } from './sheetReader.js'
import { drawInk, drawSheet, readPatches } from './testing.js'

const GAME = 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8 d4 Nbd7'.split(' ')

function sheetWith(game, options) {
  const numbers = Array.from({ length: 60 }, (_, i) => String(i + 1).replaceAll('0', 'O'))
  const texts = [...new Set([...numbers, ...game])]
  const sheet = drawSheet({ texts, ...options })
  for (let row = 0; row < sheet.rows; row += 1) {
    for (const block of [0, 1]) {
      const n = row + block * sheet.rows
      sheet.fill(block * 3, row + sheet.header, numbers[n])
      if (game[n * 2]) sheet.fill(block * 3 + 1, row + sheet.header, game[n * 2])
      if (game[n * 2 + 1]) sheet.fill(block * 3 + 2, row + sheet.header, game[n * 2 + 1])
    }
  }
  return { picture: sheet.picture, read: async (box) => readPatches(box, texts) }
}

test('finds the boxes of a tilted sheet', () => {
  for (const tilt of [0, 0.03, -0.03]) {
    const table = findTable(sheetWith([], { tilt }).picture)
    assert.equal(table.rows.length, 32, `tilt ${tilt}`)
    assert.equal(table.blocks.length, 2)
    assert.ok(table.blocks.every((b) => b.numbers))
  }
  assert.equal(findTable({ gray: new Uint8Array(1200 * 1500).fill(200), width: 1200, height: 1500 }), null)
})

test('reads the moves in the order of the printed numbers', async () => {
  const { picture, read } = sheetWith(GAME, {})
  assert.deepEqual((await readPicture(picture, read)).map((c) => c.raw), GAME)
})

test('carries on in the next block, and skips a line the player left empty', async () => {
  const long = Array.from({ length: 74 }, (_, i) => GAME[i % GAME.length])
  const { picture, read } = sheetWith(long, {})
  assert.deepEqual((await readPicture(picture, read)).map((c) => c.raw), long)
  const gap = [...long.slice(0, 20), undefined, undefined, ...long.slice(20)]
  const skipped = sheetWith(gap, {})
  assert.deepEqual((await readPicture(skipped.picture, skipped.read)).map((c) => c.raw), long)
})

test('finds the first row even if the line above it cannot be seen', async () => {
  const { picture, read } = sheetWith(GAME, { firstLine: 2 })
  assert.equal(findTable(picture).rows.length, 30) // the lines around 29 of the 30 rows
  assert.deepEqual((await readPicture(picture, read)).map((c) => c.raw), GAME)
})

test('tells empty rows within the game from the end of it', async () => {
  const long = Array.from({ length: 50 }, (_, i) => GAME[i % GAME.length])
  const withRows = (...rows) => long.map((san, i) => (rows.includes(i >> 1) ? undefined : san))
  const gaps = sheetWith(withRows(11, 13, 14), {})
  assert.deepEqual((await readPicture(gaps.picture, gaps.read)).map((c) => c.raw), withRows(11, 13, 14).filter(Boolean))
  // Four empty rows further down, someone noted a few moves that could have been played.
  const notes = [...GAME, ...Array(8).fill(undefined), 'Nf3', undefined, 'Bb5', undefined, 'O-O']
  const after = sheetWith(notes, {})
  assert.deepEqual((await readPicture(after.picture, after.read)).map((c) => c.raw), GAME)
})

test('keeps an unreadable box in the middle of the game', async () => {
  const holes = GAME.map((san, i) => (i === 7 ? undefined : san))
  const { picture, read } = sheetWith(holes, {})
  assert.deepEqual((await readPicture(picture, read)).map((c) => c.raw), GAME.map((san, i) => (i === 7 ? '' : san)))
})

test('does not pass off a photo it cannot read as a game', async () => {
  const { picture, read } = sheetWith(['QxQ', 'hh', '88', 'K', 'e4', 'e5', 'Kx', 'abc'], {})
  await assert.rejects(readPicture(picture, read), /could not read the moves/)
})

test('says where in the photo each move is', async () => {
  const { picture, read } = sheetWith(GAME, { tilt: 0 })
  const cells = await readPicture(picture, read)
  // drawSheet() puts the table 60 and 90 pixels from the edges of a 1200 x 1500 photo.
  const middle = ({ box }) => [(box.left + box.width / 2) * 1200, (box.top + box.height / 2) * 1500]
  const [x, y] = middle(cells[3]) // Black's second move
  assert.ok(Math.abs(x - (60 + 1080 * 0.395)) < 4 && Math.abs(y - (90 + (1320 / 31) * 2.6)) < 4, `${x}, ${y}`)
})

test('follows the columns of a folded sheet', async () => {
  const long = [...GAME, ...GAME, ...GAME]
  for (const fold of [0.15, 0.25, -0.2]) {
    const { picture, read } = sheetWith(long, { fold, tilt: 0 })
    assert.deepEqual((await readPicture(picture, read)).map((c) => c.raw), long, `fold ${fold}`)
  }
})

test('leaves out the result written after the last move', async () => {
  const { picture, read } = sheetWith([...GAME, '1', 'O-1'], {})
  assert.deepEqual((await readPicture(picture, read)).map((c) => c.raw), GAME)
})

test('works out the numbering when some numbers are illegible', () => {
  const left = ['', 'O', '1', '[72]', '', '4', '5', '[68]', '7', '', '9', '1O', '']
  const right = ['', '', '[17]1', '12', '1[38]', '', '', '16', '', '1[83]', '19', '', ''] // 11 to 20
  const numbering = findNumbering([left, right].map((texts) => texts.map(drawInk)), 13)
  assert.deepEqual([numbering.top, numbering.first, numbering.perBlock, numbering.lost], [2, 1, 10, 0])
  assert.equal(findNumbering([['e4', 'Nf3', 'Bb5', 'c3', '', '', '', '', ''].map(drawInk)], 9), null)
  assert.equal(findNumbering([null, null], 30), null)
  // 2 to 10 next to 12 to 20: there must be a row above these
  const count = (first) => Array.from({ length: 9 }, (_, i) => drawInk(String(first + i).replaceAll('0', 'O')))
  const cropped = findNumbering([count(2), count(12)], 9)
  assert.deepEqual([cropped.top, cropped.first, cropped.perBlock, cropped.lost], [0, 2, 9, 1])
})
