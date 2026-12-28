/**
 * How likely is a person to play this move?
 *
 * When the handwriting leaves two moves equally likely, this decides: people take pieces
 * back, save what is attacked, castle, and rarely give a rook away. It says nothing about
 * which move is good. The model was fitted to 900,000 moves by club-level players on Lichess
 * (see reader-training/moves/), so that the result is a proper probability. It names the move
 * that was played in 4 of 10 positions, out of 30 legal ones.
 */
import MODEL from './humanMoves.json' with { type: 'json' }

const [P, N, B, R, Q, K] = [1, 2, 3, 4, 5, 6]
const LETTERS = ' PNBRQK'
const VALUE = [0, 1, 3, 3.2, 5, 9, 20]
const KNIGHT = [-33, -31, -18, -14, 14, 18, 31, 33]
const DIAGONAL = [-17, -15, 15, 17]
const STRAIGHT = [-16, -1, 1, 16]
const ALL = [...DIAGONAL, ...STRAIGHT]
const SLIDES = { [B]: DIAGONAL, [R]: STRAIGHT, [Q]: ALL }

// The same tables every time: this runs for thousands of positions per scan.
const cheapest = [new Float32Array(128), new Float32Array(128)]
const count = [new Uint8Array(128), new Uint8Array(128)]

/** Works out for each side (0 = White) the cheapest piece that attacks a square, and how many do. */
function findAttacks(squares) {
  for (const table of [...cheapest, ...count]) table.fill(0)
  for (let from = 0; from < 128; from += 1) {
    if (from & 0x88 || !squares[from]) continue
    const type = Math.abs(squares[from])
    const side = squares[from] > 0 ? 0 : 1
    const hit = (s) => {
      count[side][s] += 1
      if (!cheapest[side][s] || VALUE[type] < cheapest[side][s]) cheapest[side][s] = VALUE[type]
    }
    if (type === P) {
      const ahead = from + (side ? -16 : 16)
      for (const s of [ahead - 1, ahead + 1]) if (!(s & 0x88)) hit(s)
    } else if (type === N || type === K) {
      for (const d of type === N ? KNIGHT : ALL) if (!((from + d) & 0x88)) hit(from + d)
    } else {
      for (const d of SLIDES[type]) {
        for (let s = from + d; !(s & 0x88); s += d) {
          hit(s)
          if (squares[s]) break
        }
      }
    }
  }
}

const PHASES = ['opening', 'middlegame', 'endgame']
const IN_PHASE = PHASES.map((phase) => [...LETTERS].map((letter) => `${letter} ${phase}`))

/**
 * Calls note(i, name) for everything that is typical or untypical about move i.
 * @param {number} ply  number of moves already played
 * @param {object} [reply]    the opponent's last move
 * @param {object} [earlier]  the player's own last move
 */
function judge(pos, moves, ply, reply, earlier, note) {
  const { squares, turn } = pos
  const [me, foe] = turn > 0 ? [0, 1] : [1, 0]
  findAttacks(squares)
  const enemyKing = squares.indexOf(-turn * K)

  let material = 0
  let atRisk = 0 // the most valuable thing the player stands to lose
  for (let s = 0; s < 128; s += 1) {
    const type = s & 0x88 ? 0 : Math.abs(squares[s])
    if (type < N || type === K) continue
    material += VALUE[type]
    const by = cheapest[foe][s]
    if (squares[s] * turn > 0 && by && (by < VALUE[type] - 0.5 || !count[me][s])) {
      atRisk = Math.max(atRisk, VALUE[type] - (count[me][s] ? by : 0))
    }
  }
  const phase = ply < 20 ? 0 : material > 26 ? 1 : 2

  moves.forEach((move, i) => {
    const { from, to, promotion } = move
    const type = LETTERS.indexOf(move.piece)
    const value = VALUE[type]
    const taken = move.captured ? VALUE[LETTERS.indexOf(move.captured)] : 0
    const is = (name) => note(i, name)
    is(IN_PHASE[phase][type])
    if (type === K && Math.abs(to - from) === 2) {
      is(to > from ? 'castles short' : 'castles long')
      return
    }

    // What would the opponent win by taking the piece on its new square?
    const by = cheapest[foe][to]
    const protectors = count[me][to] - (type === P && !taken ? 0 : 1)
    const loss = !by || type === K ? 0 : protectors > 0 ? Math.max(0, value - by) : value
    const net = taken - loss
    if (taken) {
      is(net >= 2.5 ? 'wins a piece' : net > 0.5 ? 'wins a pawn or so' : net > -0.5 ? 'trades' : net > -2.5 ? 'bad trade' : net > -4.5 ? 'loses a piece taking' : 'loses a rook taking')
      if (reply && to === reply.to) is('takes back')
      if (reply && to === reply.to && net > -0.5) is('takes back safely')
    } else if (net < -0.5) {
      is(net > -2.5 ? 'leaves a pawn' : net > -4.5 ? 'leaves a piece' : 'leaves a rook')
    }
    const attacker = cheapest[foe][from]
    const saves = type !== K && attacker && (attacker < value - 0.5 || !count[me][from]) && loss < 0.5
    if (saves) is(value > 2 ? 'saves a piece' : 'saves a pawn')
    if (atRisk > 1.5 && !saves && taken < atRisk) is('ignores a threat')

    const home = turn > 0 ? 0 : 7
    const rank = (s) => Math.abs((s >> 4) - home)
    if (type !== P && rank(to) !== rank(from)) is(rank(to) > rank(from) ? 'forward' : 'backward')
    if (ply < 30 && (type === N || type === B) && !rank(from)) is('develops')
    if ((type === N || type === B || type === Q) && !rank(to)) is('back to the first rank')
    if (earlier?.to === from) is(earlier.from === to ? 'takes a move back' : 'same piece again')
    if (type === K && ply < 30) is('early king move')
    if (protectors > 0 && type !== K) is('protected')
    if (type === B && (to & 7) % 5 === 1 && rank(to) === 1) is('fianchetto')
    if (type === P) {
      const file = to & 7
      if (Math.abs(to - from) === 32) is('two steps')
      if (ply < 14) is(file === 3 || file === 4 ? 'early centre pawn' : file % 7 ? 'early flank pawn' : 'early rook pawn')
      if (promotion) is(promotion === Q ? 'promotes' : 'underpromotes')
      else if (rank(to) >= 5) is('far advanced pawn')
    }
    if (type === R && (to & 7) !== (from & 7)) {
      let open = true
      for (let r = 0; r < 8; r += 1) if (squares[r * 16 + (to & 7)] === turn * P) open = false
      if (open) is('rook to an open file')
    }

    // What the piece attacks from its new square.
    let check = false
    let threat = false
    const see = (s) => {
      if (s === enemyKing) check = true
      else if (squares[s] * turn < 0 && VALUE[Math.abs(squares[s])] > value + 0.5) threat = true
    }
    const now = promotion || type
    if (now === P) for (const d of [15, 17]) see(to + turn * d)
    else if (now === N) for (const d of KNIGHT) see(to + d)
    else if (now !== K) {
      for (const d of SLIDES[now]) {
        for (let s = to + d; !(s & 0x88); s += d) {
          if (s === from || !squares[s]) continue
          see(s)
          break
        }
      }
    }
    if (check) is('check')
    if (threat) is(type === P ? 'pawn attacks a piece' : 'attacks something bigger')
  })
  return phase
}

/** What judge() has to say about each move, as lists of names. Used to fit the model. */
export function describe(pos, moves, ply, reply, earlier) {
  const found = moves.map(() => [])
  judge(pos, moves, ply, reply, earlier, (i, name) => found[i].push(name))
  return found
}

// The network. It looks at the board from the side of the player to move: one row of numbers
// for every piece on its square and for the squares of the last moves add up to a summary of
// the position, and that is compared with a row for each piece and square to move to or from.
const { hidden: H, scales, notes, promotion: PROMOTION } = MODEL
const bytes = Int8Array.from(atob(MODEL.tables), (letter) => letter.charCodeAt(0))
let used = 0
const table = (name, size) => {
  used += size
  return Float32Array.from(bytes.subarray(used - size, used), (value) => value * scales[name])
}
const BOARD = table('board', 961 * H)
const TO = table('to', 384 * H)
const FROM = table('from', 384 * H)
const TO_PHASE = table('toPhase', 3 * 384)
const FROM_PHASE = table('fromPhase', 3 * 384)
const BIAS = table('bias', H)
const summary = new Float32Array(H)

const add = (row) => {
  for (let k = 0; k < H; k += 1) summary[k] += BOARD[row * H + k]
}

/** For each move, -ln of the chance that a person plays it. Arguments as for judge(). */
export function humanCosts(pos, moves, ply, reply, earlier) {
  const { squares, turn } = pos
  const seen = (s) => ((s >> 4) * 8 + (s & 7)) ^ (turn > 0 ? 0 : 56) // 0-63, own side first
  summary.set(BIAS)
  for (let s = 0; s < 128; s += 1) {
    if (s & 0x88 || !squares[s]) continue
    const piece = squares[s] * turn
    add((piece > 0 ? piece - 1 : 5 - piece) * 64 + seen(s))
  }
  if (reply) {
    add(768 + seen(reply.to))
    add(832 + seen(reply.from))
  }
  if (earlier) add(897 + seen(earlier.to))
  for (let k = 0; k < H; k += 1) summary[k] = Math.min(1, Math.max(0, summary[k]))

  const scores = new Float64Array(moves.length)
  const phase = judge(pos, moves, ply, reply, earlier, (i, name) => {
    scores[i] += notes[name] ?? 0
  })
  moves.forEach(({ piece, from, to, promotion }, i) => {
    const type = (LETTERS.indexOf(piece) - 1) * 64
    const start = type + seen(from)
    const end = type + seen(to)
    let score = TO_PHASE[phase * 384 + end] + FROM_PHASE[phase * 384 + start] + PROMOTION[promotion]
    for (let k = 0; k < H; k += 1) score += summary[k] * (TO[end * H + k] + FROM[start * H + k])
    scores[i] += score
  })
  const top = Math.max(...scores)
  let total = 0
  for (const score of scores) total += Math.exp(score - top)
  return scores.map((score) => top - score + Math.log(total))
}
