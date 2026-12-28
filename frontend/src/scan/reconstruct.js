/**
 * Turn what was read from a scoresheet into the game that was played.
 *
 * Checking one move at a time fails badly on real sheets: a single misread leaves the
 * board in the wrong position and every later move then looks illegal. Instead this follows
 * hundreds of possible games in parallel (a beam search) and keeps the one that explains
 * the whole sheet with the fewest, most believable misreadings. That also catches the
 * nastiest error, a misread that is itself a legal move, once later moves contradict it.
 */
import { Chess } from 'chess.js'
import { keyAfter, legalMoves, play, squareName, startPosition } from './board.js'
import { humanCosts } from './humanMoves.js'
import { inkCost } from './ink.js'
import { cleanReading, matchCost } from './notation.js'

// Costs share the scale of matchCost(): about 0.3 for a common mix-up, 1 for an odd one.
const SAME_MOVE = 0.25 // up to here it is the same move, just written differently
const MATCH_LIMIT = 1.9 // beyond this, the reading does not support the move at all
const OTHER_READING = 0.35 // using the reader's second choice instead of its first
const BLANK = 1.2 // the cell is empty or could not be read
const IGNORED = 2.4 // the cell says something else entirely
const FORGOTTEN = 2.6 // a move was played but never written down

// How far behind the runner-up must be. Measured on 200 simulated scans of real games: a
// correction closer than 0.3 was wrong 25-50% of the time, one further ahead about 5%. A
// plain reading with a rival closer than 0.2 was wrong 10% of the time, otherwise 1%.
const SURE_OF_FIX = 0.3
const SURE_OF_READING = 0.2
const TIE = 0.05

const WIDTH = 200 // games followed in parallel
const GAP = 3.2 // drop a game this much worse than the best one
const WILD = 3 // only the best few games may ignore a cell or add a forgotten move,
const WILD_WIDTH = 150 // but those get places of their own for a while, because it
const WILD_CELLS = 12 // takes a few moves before they turn out to be right
const CLOSE = 1.2 // rivals further behind than this cast no doubt on the winner
const FEW = 5 // with more equally good moves than this for an empty box, naming some is no help
const LOST = { cells: 6, cost: 5 } // so much cost in so few cells: the thread is lost

// The reader on this device gives the odds of each character instead of a text (see ink.js).
// There every legal move stays possible, because one illegible box must not end the search,
// and what people usually play helps to choose.
export const INK = {
  scale: 0.15, // from -ln(odds) to the costs above
  worst: 1.8, // the most one box can count against a move
  human: 0.15, // weight of humanCosts(),
  strange: 6, // which counts no further than this, because people do play strange moves
  width: 300,
  gap: 4,
  // How far ahead a move must be. On 45 real sheets the reader had never seen, one that was
  // ahead by less than 0.5 was wrong in 1 of 5 cases, any other in 1 of 900.
  sure: 0.5,
  last: 0.5, // no later move confirms the last one, and it may be a note, so it has to fit this well
  fair: 0.1, // closer than this, the player has to say which it was
  lost: 9.5, // readable sheets stayed below 8, boxes in random order came to more than 10
}

function search(cells) {
  const withInk = cells.some((c) => c.ink)
  const width = withInk ? INK.width : WIDTH
  const gap = withInk ? INK.gap : GAP
  let beam = [{ pos: startPosition(), cost: 0, node: null, wild: -Infinity }]
  const totals = []
  const rivals = [] // other explanations, noted where they end

  for (let index = 0; index < cells.length; index += 1) {
    const { locked, readings, ink } = cells[index]
    const known = new Map()
    const costOf = (move) => {
      if (!known.has(move.id)) {
        const costs = ink
          ? [INK.worst, INK.scale * inkCost(ink, move)]
          : readings.map((r, i) => matchCost(r, move) + (i ? OTHER_READING : 0))
        known.set(move.id, costs.length ? Math.min(...costs) : BLANK)
      }
      return known.get(move.id)
    }

    const next = new Map()
    const twins = []
    let lowest = Infinity
    const add = (state, move, cost, wild = state.wild, odd = 0) => {
      const total = state.cost + cost + odd
      if (total > lowest + gap) return
      lowest = Math.min(lowest, total)
      const entry = { from: state, cost: total, wild, node: { index, move, cost, total, prev: state.node } }
      const key = keyAfter(state.pos, move)
      const twin = next.get(key)
      if (twin) twins.push(total < twin.cost ? twin : entry)
      if (!twin || total < twin.cost) next.set(key, entry)
    }
    const readCell = (state, moves, limit) => {
      const costs = moves.map(costOf)
      const least = Math.min(...costs)
      if (least > limit || state.cost + least > lowest + gap) return
      const odd = withInk && !locked && humanCosts(state.pos, moves, index, state.node?.move, state.node?.prev?.move)
      moves.forEach((m, i) => {
        if (costs[i] <= limit) add(state, m, costs[i], state.wild, odd ? INK.human * Math.min(INK.strange, odd[i]) : 0)
      })
    }

    beam.forEach((state, rank) => {
      const moves = legalMoves(state.pos)
      readCell(state, moves, locked ? 0 : MATCH_LIMIT)
      if (rank >= WILD || locked || !(ink || readings.length)) return
      for (const m of moves) {
        if (costOf(m) > MATCH_LIMIT) add(state, m, IGNORED, index)
        // Perhaps a move was played but not written down, after which this cell makes sense.
        const total = state.cost + FORGOTTEN
        const node = { index, move: m, cost: FORGOTTEN, total, forgotten: true, prev: state.node }
        const pos = play(state.pos, m)
        readCell({ pos, node, cost: total, wild: index }, legalMoves(pos), SAME_MOVE)
      }
    })

    const states = [...next.values()].sort((a, b) => a.cost - b.cost)
    if (!states.length) return { beam, rivals, impossibleAt: index }
    const best = states[0].cost
    const room = { tame: width, wild: WILD_WIDTH }
    beam = []
    for (const s of states) {
      if (s.cost > best + gap) break
      if (room[index - s.wild < WILD_CELLS ? 'wild' : 'tame']-- > 0) beam.push(s)
      else twins.push(s)
    }
    for (const s of beam) s.pos = play(s.from.pos, s.node.move)
    for (const s of twins) if (s.cost < best + CLOSE) rivals.push(s)
    totals.push(best)
    if (index >= LOST.cells && best - totals[index - LOST.cells] >= (withInk ? INK.lost : LOST.cost)) {
      return { beam, rivals, lostAt: index - LOST.cells }
    }
  }
  return { beam, rivals }
}

/**
 * For each cell on the path, the other moves it might have been and how much worse the
 * best game with that move explains the sheet. Sorted, closest rival first.
 */
function findAlternatives(path, rivals) {
  const onPath = new Set(path)
  const total = new Map(path.map((n) => [n.index, n.total]))
  const chosen = new Map(path.filter((n) => !n.forgotten).map((n) => [n.index, n]))
  const found = new Map(path.map((n) => [n, new Map()]))
  for (const { node, cost } of rivals) {
    const behind = cost - total.get(node.index)
    for (let n = node; n && !onPath.has(n); n = n.prev) {
      const other = !n.forgotten && chosen.get(n.index)
      if (!other || other.move.id === n.move.id) continue
      const list = found.get(other)
      if (!(behind >= list.get(n.move.id)?.behind)) list.set(n.move.id, { move: n.move, cost: n.cost, behind })
    }
  }
  return new Map([...found].map(([n, list]) => [n, [...list.values()].sort((a, b) => a.behind - b.behind)]))
}

// A move, or one that breaks off: Rxb5, Rxb, RxB, exd8=Q, O-O
const LIKE_A_MOVE = /^([KQRBN][a-h]?[1-8]?x?([a-h][1-8]?|[KQRBN])?|[a-h](x?[a-h]|x[KQRBN])?([1-8](=?[QRBN])?)?|[a-h]x|O-?O(-?O)?)$/

/**
 * Players often write something after the last move: "White resigned", the time, a signature.
 * Such boxes look like no move and fit none of the legal ones. A last move that is only hard to
 * read must not get lost, so this wants clear evidence.
 * @returns {number} where the notes start, or the number of moves if there are none
 */
function findNotes(moves, costs) {
  let [start, evidence, most] = [moves.length, 0, 0.4]
  for (let i = moves.length - 1; i >= 0; i -= 1) {
    const { raw, ink } = moves[i]
    if (!ink) evidence += 0.2
    else if (costs[i] === undefined || (raw.length > 1 && LIKE_A_MOVE.test(raw))) evidence -= Math.max(0.3, INK.worst - (costs[i] ?? 0))
    else evidence += costs[i] - 1
    if (evidence > most) [start, most] = [i, evidence]
  }
  return start
}

/**
 * @param {Array<{raw?: string, alts?: string[], unsure?: boolean, ink?: object, locked?: string}>} input
 *   One entry per move, White first: what was read, other possible readings, whether the
 *   reader had doubts, the ink itself if it was read on this device (see ink.js), and the
 *   move the player confirmed (which is then taken as fact).
 * @returns {Array} the same entries, each with `san`, `suggestions` and a `status`:
 *   'ok'       read and legal
 *   'unsure'   legal, but worth a look
 *   'fixed'    misread, and corrected because only this fits the rest of the game
 *   'problem'  the player has to say what was played here
 *   'pending'  cannot be checked until the problem before it is settled
 *   `illegal` says that what was read is no move in this position, however loosely it may be written.
 *   The result can be longer than the input: a move that seems to have been left off the
 *   sheet is added with `missing: true` and status 'problem'. It can also be shorter: notes
 *   after the last move are left out. For a problem, `san` is only the best guess, there to
 *   keep the game going.
 */
export function reconstructGame(input) {
  const cells = input.map(({ raw, alts = [], locked, ink }) => ({
    locked: !!locked,
    ink: locked ? null : ink,
    readings: [...new Set((locked ? [locked] : [raw, ...alts]).map(cleanReading).filter(Boolean))],
  }))
  const { beam, rivals, impossibleAt, lostAt } = search(cells)
  let path = []
  for (let n = beam[0].node; n; n = n.prev) path.unshift(n)
  const alternatives = findAlternatives(path, [...rivals, ...beam.slice(1)])

  // Where the thread is lost, everything from the first cell that did not fit is guesswork.
  const misfit = lostAt === undefined ? -1 : path.findIndex((n) => n.index >= lostAt && n.cost > SAME_MOVE)
  const stuckAt = impossibleAt ?? path[misfit]?.index ?? input.length
  if (misfit >= 0) path = path.slice(0, misfit)

  const chess = new Chess()
  const sanOf = ({ from, to, promotion }) => {
    try {
      const { san } = chess.move({ from: squareName(from), to: squareName(to), promotion: ' pnbrq'[promotion] })
      chess.undo()
      return san
    } catch {
      return null // legal in the other game, not in this one
    }
  }
  let pos = startPosition()
  const suggest = (index, first = []) => {
    const readings = input[index] ? [input[index].raw, ...(input[index].alts || [])].map(cleanReading).filter(Boolean) : []
    const ink = input[index]?.ink
    const nearest = legalMoves(pos)
      .map((move) => ({ move, cost: ink ? INK.scale * inkCost(ink, move) : Math.min(...readings.map((r) => matchCost(r, move))) }))
      .filter((o) => o.cost <= MATCH_LIMIT)
      .sort((a, b) => a.cost - b.cost)
    const sans = [...first, ...nearest.slice(0, 5).map((o) => o.move)].map(sanOf)
    return [...new Set(sans.filter(Boolean))].slice(0, 5)
  }
  const isIllegal = (raw) => {
    const reading = cleanReading(raw)
    const without = reading.replace('x', '') // an "x" too many is only a slip
    return !!reading && !legalMoves(pos).some((move) => Math.min(matchCost(reading, move), matchCost(without, move)) <= SAME_MOVE)
  }

  const moves = path.map((n, k) => {
    // "Bb5" from another square is still "Bb5", unless both bishops could really go there.
    const legal = new Set(legalMoves(pos).map((m) => m.id))
    const rivalMoves = alternatives.get(n).filter(({ move: { id, piece, to, promotion } }) => {
      return legal.has(id) || piece !== n.move.piece || to !== n.move.to || promotion !== n.move.promotion
    })
    const lead = rivalMoves[0]?.behind ?? Infinity
    // "Nd7" when either knight can go there, and nothing later on tells which it was
    const ambiguous = n.cost <= SAME_MOVE && rivalMoves.some((r) => r.cost <= SAME_MOVE && r.behind < TIE)
    const entry = n.forgotten ? { raw: '', missing: true } : { ...input[n.index] }
    const { locked, ink } = cells[n.index]
    const status = () => {
      if (n.forgotten) return 'problem'
      if (locked) return 'ok'
      if (ambiguous || n.cost >= IGNORED) return 'problem'
      if (ink) {
        if (lead >= 0 && lead < INK.fair) return 'problem'
        return lead < INK.sure || n.cost >= (k === path.length - 1 ? INK.last : INK.worst) ? 'unsure' : 'ok'
      }
      if (n.cost > SAME_MOVE) return lead < SURE_OF_FIX ? 'problem' : 'fixed'
      return entry.unsure || lead < SURE_OF_READING ? 'unsure' : 'ok'
    }
    entry.status = status()
    const empty = n.forgotten || !(ink || cells[n.index].readings.length)
    const clueless = empty && rivalMoves.filter((r) => r.behind < TIE).length >= FEW
    entry.suggestions = clueless ? [] : suggest(n.forgotten ? -1 : n.index, [n.move, ...rivalMoves.slice(0, 3).map((r) => r.move)])
    entry.san = sanOf(n.move)
    entry.illegal = isIllegal(entry.raw)
    chess.move(entry.san)
    pos = play(pos, n.move)
    return entry
  })
  for (let i = stuckAt; i < input.length; i += 1) {
    const here = i === stuckAt
    const entry = { ...input[i], san: input[i].locked || input[i].raw || '', status: here ? 'problem' : 'pending', illegal: here && isIllegal(input[i].raw) }
    entry.suggestions = here ? suggest(i) : []
    if (here) delete entry.locked // that move cannot have been played here
    moves.push(entry)
  }
  // Only right after a scan. Later on, a move that does not fit yet may be the player's to settle.
  const isNew = cells.some((c) => c.ink) && !cells.some((c) => c.locked)
  return isNew ? moves.slice(0, findNotes(moves, path.map((n) => n.cost))) : moves
}
