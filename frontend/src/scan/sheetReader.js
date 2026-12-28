/**
 * Reads a scoresheet on this device: finds the boxes, reads the printed move numbers to know
 * which box is which, then reads the moves. It needs no server.
 */
import { cutBox, findTable, lineAt, placeOf } from './findTable.js'
import { readText, textCost } from './ink.js'

const UNREADABLE = 8 // a number that fits worse than this tells us nothing
const NO_NUMBER = 5 // for a row that is not supposed to have one
const MOST_LOST = 3 // rows of a block that findTable() may have missed
const EMPTY = 1.5 // how well "nothing" must fit a box for it to count as empty

/**
 * Which move is in which row? Tries every way the rows could be numbered and takes the one that
 * agrees best with all the printed numbers together, so that a few illegible ones do no harm.
 * @param {Array<Array|null>} blocks  what the reader made of the numbers of each block, from
 *   the top row down; null for a block without any
 * @returns {{ top: number, first: number, perBlock: number, lost: number } | null}
 *   top: rows of headings above the moves; first: the number of the first move; perBlock: rows
 *   of moves in each block; lost: how many more there must be, going by the numbers of the
 *   next block. Null if the numbers do not tell.
 */
export function findNumbering(blocks, rowCount) {
  // What it costs, down to each row, if the rows of this block say "row + shift"
  const known = blocks.map(() => new Map())
  const costsDown = (block, shift) => {
    let costs = known[block].get(shift)
    if (!costs) {
      costs = [0]
      blocks[block].forEach((ink, row) => {
        costs.push(costs[row] + Math.min(UNREADABLE, textCost(ink, String(row + shift).replaceAll('0', 'O'))))
      })
      known[block].set(shift, costs)
    }
    return costs
  }
  const tries = []
  for (let top = 0; top <= Math.min(12, rowCount - 8); top += 1) {
    for (let perBlock = 8; perBlock <= rowCount - top; perBlock += 1) {
      for (let first = 1; first <= 150; first += 1) {
        for (let lost = 0; lost <= (blocks.length > 1 ? MOST_LOST : 0); lost += 1) {
          let cost = 0
          blocks.forEach((inks, block) => {
            if (!inks) return
            const costs = costsDown(block, first - top + block * (perBlock + lost))
            cost += costs[top + perBlock] - costs[top] + NO_NUMBER * (rowCount - perBlock)
          })
          tries.push({ cost, top, first, perBlock, lost })
        }
      }
    }
  }
  const best = tries.reduce((a, b) => (b.cost < a.cost ? b : a), { cost: Infinity })
  // With one block, only the end of the numbers depends on perBlock, and that may be unclear.
  const same = (t) =>
    t.first - t.top === best.first - best.top && (blocks.length === 1 || t.perBlock + t.lost === best.perBlock + best.lost)
  const rival = tries.reduce((least, t) => (same(t) ? least : Math.min(least, t.cost)), Infinity)
  return rival - best.cost > UNREADABLE ? best : null
}

/** Adds rows above and below the table, as far as they are in the photo. */
function addRows(rows, above, below, { width, height }) {
  const all = [...rows]
  const add = (count, [edge, before], put) => {
    for (let i = 0; i < count; i += 1) {
      const line = { ys: edge.ys.map((y, s) => 2 * y - before.ys[s]) }
      const middle = (lineAt(line, width / 2, width) + lineAt(edge, width / 2, width)) / 2
      if (middle < 0 || middle > height) break
      put(line)
      ;[edge, before] = [line, edge]
    }
  }
  add(above, all, (line) => all.unshift(line))
  add(below, [all.at(-1), all.at(-2)], (line) => all.push(line))
  return all
}

/**
 * Where the moves are, with the rows that findTable() missed. A line is easily lost where a
 * dark heading touches it, but the numbers tell that there must be another row.
 */
function completeRows({ rows, blocks }, { top, first, perBlock, lost }, picture) {
  const above = first - 1 <= (blocks.length > 1 ? lost : MOST_LOST) ? first - 1 : 0
  const start = top - above
  const count = perBlock + (blocks.length > 1 ? lost : above)
  const taller = addRows(rows, Math.max(0, -start), 0, picture)
  const added = taller.length - rows.length
  const all = addRows(taller, 0, Math.max(0, start + count - rows.length + 1), picture)
  return { rows: all, top: start + added, first: first - above, perBlock: count }
}

/** Nothing that looks like a game. The photo may lie on its side or upside down (see readAnyWayUp). */
const unreadable = (message) => Object.assign(new Error(message), { code: 'unreadable' })

const NOTATION = /^([KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](x?[a-h])?[1-8]|O-?O(-?O)?)$/
const FIRST_MOVE = /^([a-h][34]|N[acfh]3)$/

const isMove = (ink) => NOTATION.test(readText(ink))
const isEmpty = (ink) => textCost(ink, '') < EMPTY

// Handwriting stands on the lower line rather than in the middle of the box, and some players
// write so low that it hangs in the row below. These are shares of the height of a row.
const USUAL = 0.1
const OTHERS = [0.3, -0.1]

/**
 * Reads the boxes. If many do not look like chess moves, tries cutting them out a little lower
 * and higher as well, and keeps the height at which the reader is most certain.
 * @param {Array<(lower: number) => object>} boxes  each cuts out one box at the given height
 * @returns {Promise<{ inks: Array, lower: number }>} what was read, and at which height
 */
async function readBoxes(boxes, read, onProgress) {
  const inks = []
  for (const cut of boxes) {
    inks.push(await read(cut(USUAL)))
    onProgress((inks.length + 1) >> 1)
  }
  const written = inks.filter((ink) => !isEmpty(ink))
  if (written.filter(isMove).length > written.length * 0.8) return { inks, lower: USUAL }

  const doubt = (list) => list.reduce((sum, ink) => sum + ink.doubt, 0)
  const end = inks.lastIndexOf(written.at(-1)) + 1
  let best = { inks: inks.slice(0, end), lower: USUAL }
  for (const lower of OTHERS) {
    const again = []
    for (const cut of boxes.slice(0, end)) again.push(await read(cut(lower)))
    if (doubt(again) < doubt(best.inks) * 0.97) best = { inks: again, lower }
  }
  return { inks: [...best.inks, ...inks.slice(end)], lower: best.lower }
}

const RESULT = /^(?!2$)[O12x=-]*$/ // what is left of "1-0" or "1/2" in the boxes after the last move
const CASTLING = /^O-?O(-?O)?$/

/**
 * Leaves out what comes after the game. Players skip a line now and then, and a box may look
 * empty though it is not, so the first empty row is not always the end: that is where most of
 * the rows before are full and most of those after it are not.
 */
function cutAtTheEnd(cells) {
  const pairs = Array.from({ length: Math.ceil(cells.length / 2) }, (_, row) => [cells[row * 2], cells[row * 2 + 1]])
  const written = pairs.map((pair) => pair.filter((cell) => cell && !cell.empty).length)
  let [end, balance, best] = [0, 0, 0]
  written.forEach((count, row) => {
    balance += count - 1 // up for a full row, down for an empty one
    if (count && balance >= best) [end, best] = [row + 1, balance]
  })
  const out = pairs.slice(0, end).filter((_, row) => written[row]).flat().map((cell) => cell ?? { empty: true })
  while (out.length && (out.at(-1).empty || (RESULT.test(out.at(-1).raw) && !CASTLING.test(out.at(-1).raw)))) out.pop()
  return out
}

/**
 * Reads every box of the table, written in or not.
 * @param {{gray: Uint8Array, width: number, height: number}} picture
 * @param {(box: object) => Promise<object>} read  turns a box from cutBox() into ink (see ink.js)
 * @param {(moves: number) => void} [onProgress]
 * @returns {Promise<Array<{raw: string, ink: object, empty: boolean, box: object}>>}  in the
 *   order of the moves: what is in the box, and its place in the photo (see placeOf())
 */
export async function readTable(picture, read, onProgress = () => {}) {
  const table = findTable(picture)
  if (!table) {
    throw unreadable('Pigeon could not find the table of moves in this photo. Lay the sheet flat and photograph it from straight above, with the whole table in view.')
  }
  const { blocks } = table
  let { rows } = table
  const box = (row, columns, options) => cutBox(picture, rows[row], rows[row + 1], columns, options)

  // Printed numbers never touch the lines, so they are cut out tightly and come out larger.
  const numbers = []
  for (const block of blocks) {
    const inks = []
    for (let row = 0; row < rows.length - 1; row += 1) {
      if (block.numbers) inks.push(await read(box(row, block.numbers, { strip: 0 })))
      else if (block.numbersEnd) inks.push(await read(box(row, block.white, { strip: 0, to: block.numbersEnd })))
    }
    numbers.push(inks.length ? inks : null)
  }
  const numbering = findNumbering(numbers, rows.length - 1)
  let [top, first] = [0, 1]
  let perBlock
  if (numbering) {
    ;({ rows, top, first, perBlock } = completeRows(table, numbering, picture))
  } else {
    // Then the moves start where a possible first move is written.
    rows = addRows(rows, 1, 0, picture)
    const last = Math.min(12, rows.length - 1)
    while (top < last && !FIRST_MOVE.test(readText(await read(box(top, blocks[0].white, { from: blocks[0].numbersEnd }))))) top += 1
    if (top === last) top = rows.length - table.rows.length
    perBlock = rows.length - 1 - top
  }

  const places = [] // of the boxes: which move belongs there, and where it is on the sheet
  for (const [i, block] of blocks.entries()) {
    for (let row = Math.max(0, top); row < Math.min(top + perBlock, rows.length - 1); row += 1) {
      const pair = (first - 1 + i * perBlock + row - top) * 2
      places.push({ ply: pair, row, columns: block.white, from: block.numbersEnd }, { ply: pair + 1, row, columns: block.black })
    }
  }
  const boxes = places.map(({ row, columns, from }) => (lower) => box(row, columns, { from, lower }))
  const { inks, lower } = await readBoxes(boxes, read, onProgress)
  const cells = []
  places.forEach(({ ply, row, columns, from }, i) => {
    const place = placeOf(picture, rows[row], rows[row + 1], columns, { from, lower })
    cells[ply] = { raw: readText(inks[i]), ink: inks[i], empty: isEmpty(inks[i]), box: place }
  })
  return cells
}

/**
 * Reads the moves of a game. Arguments as for readTable().
 * @returns {Promise<Array<{raw: string, ink?: object, box?: object}>>} one entry per move, for
 *   reconstructGame()
 */
export async function readPicture(picture, read, onProgress) {
  const cells = await readTable(picture, read, onProgress)
  const start = cells.findIndex(Boolean)
  if (start > 1) {
    throw new Error(`The first move in this photo is number ${(start >> 1) + 1}. Pigeon can only check games from move 1 so far, so the top of the table has to be in view.`)
  }
  const written = cutAtTheEnd(cells)
  // On the messiest of 206 real sheets, 6 of 10 boxes look like moves. Upside down, it is hardly
  // ever half, and then the game does not begin with a possible first move.
  const filled = written.filter((cell) => !cell.empty)
  const share = filled.filter(({ ink }) => isMove(ink)).length / filled.length
  if (filled.length < 4 || share < 0.5 || (share < 0.7 && !FIRST_MOVE.test(written[0].raw))) {
    throw unreadable('Pigeon could not read the moves in this photo. Try a sharper, closer photo in good light, with the sheet as flat as possible.')
  }
  return written.map(({ raw, ink, empty, box: place }) => (empty ? { raw: '', box: place } : { raw, ink, box: place }))
}
