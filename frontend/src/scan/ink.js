/**
 * How well does a legal move match the ink in a box?
 *
 * The reader on this device (readHere.worker.js) does not just say what it thinks a box says. For
 * every narrow slice of the box it gives the probability of each character. That lets us ask
 * a far better question than "what does this say?", namely "how likely is it that this ink
 * says Nf3?", and ask it for every move that is legal at that point.
 */
import { squareName } from './board.js'

/** The characters the reader knows. In its output, number 0 stands for "no character here". */
export const LETTERS = 'KQRBNabcdefgh123456789xO-='
export const CLASSES = LETTERS.length + 1
const NUMBER = Object.fromEntries([...LETTERS].map((letter, i) => [letter, i + 1]))

// Probabilities are kept as bytes, as -ln(p) in steps of 1/20, relative to the likeliest
// character of the slice. That is 100 KB for a whole sheet and loses nothing that matters.
const FINE = 20
const CHANCE = Float64Array.from({ length: 256 }, (_, i) => Math.exp(-i / FINE))

/**
 * @param {Float32Array} probabilities  slices x CLASSES
 * @returns {{ slices: number, odds: Uint8Array, doubt: number }} `doubt` is 0 if the reader was
 *   certain of every slice, and grows with every slice where it was not
 */
export function packInk(probabilities, slices) {
  const odds = new Uint8Array(slices * CLASSES)
  let doubt = 0
  for (let s = 0; s < slices; s += 1) {
    const row = probabilities.subarray(s * CLASSES, (s + 1) * CLASSES)
    const top = Math.max(...row)
    doubt -= Math.log(top)
    for (let c = 0; c < CLASSES; c += 1) {
      odds[s * CLASSES + c] = Math.min(255, Math.round(-Math.log(Math.max(row[c] / top, 1e-9)) * FINE))
    }
  }
  return { slices, odds, doubt }
}

/** What the reader would say if it had to choose without knowing anything about the game. */
export function readText({ slices, odds }) {
  let text = ''
  let last = 0
  for (let s = 0; s < slices; s += 1) {
    const best = odds.subarray(s * CLASSES, (s + 1) * CLASSES).indexOf(0)
    if (best > 0 && best !== last) text += LETTERS[best - 1]
    last = best
  }
  return text
}

const known = new WeakMap() // costs worked out before, per box

/**
 * How much less likely this text is than whatever fits the ink best, as -ln of the odds:
 * 0 is a perfect match, 3 is twenty times less likely, 10 is out of the question.
 * Adds up every way to spread the characters over the slices (the "forward" half of CTC).
 */
export function textCost(ink, text) {
  let costs = known.get(ink)
  if (!costs) known.set(ink, (costs = new Map()))
  if (costs.has(text)) return costs.get(text)

  // The characters with an optional pause before, between and after them.
  const path = new Uint8Array(text.length * 2 + 1)
  for (let i = 0; i < text.length; i += 1) path[i * 2 + 1] = NUMBER[text[i]]
  let now = new Float64Array(path.length)
  let next = new Float64Array(path.length)
  now[0] = CHANCE[ink.odds[0]]
  if (text) now[1] = CHANCE[ink.odds[path[1]]]
  let log = 0
  for (let s = 1; s < ink.slices; s += 1) {
    let sum = 0
    for (let i = 0; i < path.length; i += 1) {
      let ways = now[i] + (i > 0 ? now[i - 1] : 0)
      if (i > 1 && path[i] && path[i] !== path[i - 2]) ways += now[i - 2]
      sum += next[i] = ways * CHANCE[ink.odds[s * CLASSES + path[i]]]
    }
    if (!sum) break
    for (let i = 0; i < path.length; i += 1) next[i] /= sum
    log += Math.log(sum)
    ;[now, next] = [next, now]
  }
  const ending = now.at(-1) + (text ? now.at(-2) : 0)
  const cost = ending > 0 ? Math.max(0, -log - Math.log(ending)) : Infinity
  costs.set(text, cost)
  return cost
}

/** The ways a player might write this move, each with a cost for being less usual. */
function spellings({ piece, from, to, captured, promotion }) {
  const start = squareName(from)
  const square = squareName(to)
  if (piece === 'K' && Math.abs(to - from) === 2) {
    return to > from ? [['O-O', 0], ['OO', 0.5]] : [['O-O-O', 0], ['OOO', 0.5]]
  }
  if (piece !== 'P') {
    const starts = [['', 0], [start[0], 2], [start[1], 3]]
    const list = starts.map(([s, cost]) => [piece + s + square, cost + (captured ? 1 : 0)])
    if (!captured) return list
    for (const [s, cost] of starts) list.push([`${piece}${s}x${square}`, cost])
    if (captured !== 'P') list.push([`${piece}x${captured}`, 3], [`${piece}x${captured}${square}`, 3])
    list.push([`${piece}x${square[0]}`, 3])
    return list
  }
  const list = [[square, 0]]
  if (captured) {
    list.splice(0, 1, [`${start[0]}x${square}`, 0], [start[0] + square, 1.5], [`${start[0]}x${square[0]}`, 2.5])
    list.push([start[0] + square[0], 2.5])
    if (captured !== 'P') list.push([`${start[0]}x${captured}`, 3])
  }
  if (!promotion) return list
  const letter = ' PNBRQ'[promotion]
  return list.flatMap(([text, cost]) => [
    [`${text}=${letter}`, cost],
    [text + letter, cost],
    [text, cost + (letter === 'Q' ? 1 : 8)],
  ])
}

/**
 * How this move was most likely written, if that is what the ink says, and how well it fits.
 * @param {object} move  a move from legalMoves() in board.js
 */
export function bestSpelling(ink, move) {
  let best = { text: '', cost: Infinity }
  for (const [text, extra] of spellings(move)) {
    if (extra >= best.cost) continue
    const cost = extra + textCost(ink, text)
    if (cost < best.cost) best = { text, cost }
  }
  return best
}

export const inkCost = (ink, move) => bestSpelling(ink, move).cost
