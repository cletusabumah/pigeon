/**
 * A small, fast chess board, used only while reconstructing a scanned game.
 *
 * chess.js stays the authority for everything the app shows or saves. It builds SAN and FEN text
 * for every move, though, which makes it too slow to follow hundreds of candidate games
 * at once on a phone. board.test.js checks this file against chess.js move by move.
 *
 * Squares use the 0x88 layout: a1 = 0x00, h1 = 0x07, a8 = 0x70. White pieces are positive.
 */
const [P, N, B, R, Q, K] = [1, 2, 3, 4, 5, 6]
const LETTERS = ' PNBRQK'
const KNIGHT = [-33, -31, -18, -14, 14, 18, 31, 33]
const DIAGONAL = [-17, -15, 15, 17]
const STRAIGHT = [-16, -1, 1, 16]
const ALL = [...DIAGONAL, ...STRAIGHT]
const SLIDES = { [B]: DIAGONAL, [R]: STRAIGHT, [Q]: ALL }

// Castling rights as bits: White short/long, Black short/long. Touching a square clears some.
const RIGHTS = new Uint8Array(128).fill(15)
Object.assign(RIGHTS, { 0x04: 12, 0x07: 14, 0x00: 13, 0x74: 3, 0x77: 11, 0x70: 7 })

// Fixed pseudo-random numbers that let equal positions be recognised (Zobrist hashing).
let seed = 0x9e3779b9
const HASH = Int32Array.from({ length: 13 * 128 }, () => {
  seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5
  return (seed ^ (seed >>> 13)) | 0
})
const hash = (piece, square) => HASH[(piece + 6) * 128 + square]

export const squareName = (s) => 'abcdefgh'[s & 7] + ((s >> 4) + 1)

export function startPosition() {
  const squares = new Int8Array(128)
  ;[R, N, B, Q, K, B, N, R].forEach((piece, file) => {
    squares[file] = piece
    squares[0x10 + file] = P
    squares[0x60 + file] = -P
    squares[0x70 + file] = -piece
  })
  return { squares, turn: 1, rights: 15, ep: -1, hash: 0 }
}

/** Calls put(square, piece) for every square that a move changes. */
function eachChange({ squares, turn, ep }, { from, to, promotion }, put) {
  const piece = squares[from]
  put(from, 0)
  put(to, promotion ? turn * promotion : piece)
  if (piece === turn * P && to === ep) put(to - turn * 16, 0)
  if (piece === turn * K && Math.abs(to - from) === 2) {
    put(to > from ? to + 1 : to - 2, 0)
    put(to > from ? to - 1 : to + 1, turn * R)
  }
}

const rightsAfter = (pos, move) => pos.rights & RIGHTS[move.from] & RIGHTS[move.to]
const epAfter = ({ piece, from, to }) => (piece === 'P' && Math.abs(to - from) === 32 ? (from + to) >> 1 : -1)
function hashAfter(pos, move) {
  let value = pos.hash
  eachChange(pos, move, (square, piece) => {
    value ^= hash(pos.squares[square], square) ^ hash(piece, square)
  })
  return value
}

/** Apply a move from legalMoves() and return the new position. */
export function play(pos, move) {
  const squares = pos.squares.slice()
  eachChange(pos, move, (square, piece) => {
    squares[square] = piece
  })
  return { squares, turn: -pos.turn, rights: rightsAfter(pos, move), ep: epAfter(move), hash: hashAfter(pos, move) }
}

/** Identifies the position a move leads to (pieces, castling, en passant) without setting it up. */
export const keyAfter = (pos, move) =>
  (hashAfter(pos, move) >>> 0) * 0x1000 + (rightsAfter(pos, move) << 8) + epAfter(move) + 1

function attacked(squares, target, by) {
  for (const side of [15, 17]) {
    const s = target - by * side
    if (!(s & 0x88) && squares[s] === by * P) return true
  }
  for (const d of KNIGHT) if (!((target + d) & 0x88) && squares[target + d] === by * N) return true
  for (let i = 0; i < 8; i += 1) {
    const slider = i < 4 ? B : R
    for (let s = target + ALL[i], first = true; !(s & 0x88); s += ALL[i], first = false) {
      const piece = squares[s] * by
      if (piece === slider || piece === Q || (first && piece === K)) return true
      if (squares[s]) break
    }
  }
  return false
}

/**
 * @returns {Array<{piece: string, from: number, to: number, captured: string, promotion: number, id: number}>}
 *   piece and captured are letters (captured is '' if nothing was taken), promotion is 0 or
 *   the index of the new piece in ' PNBRQK'. Moves with the same id read the same on paper.
 */
export function legalMoves(pos) {
  const { squares, turn } = pos
  const moves = []
  const king = squares.indexOf(turn * K)
  const inCheck = attacked(squares, king, -turn)
  // Only a piece in line with the king can uncover an attack on it by moving away.
  const mayUncover = (from) => {
    const away = from - king
    return Math.abs(away) < 8 || !(away % 16) || !(away % 15) || !(away % 17)
  }

  const add = (from, to, promotion = 0) => {
    const type = squares[from] * turn
    const enPassant = type === P && to === pos.ep
    const victim = enPassant ? to - turn * 16 : to
    const taken = squares[victim]
    if (inCheck || type === K || enPassant || mayUncover(from)) {
      // Make the move on the board just long enough to see whether the king is safe.
      squares[victim] = 0
      squares[to] = squares[from]
      squares[from] = 0
      const safe = !attacked(squares, type === K ? to : king, -turn)
      squares[from] = squares[to]
      squares[to] = 0
      squares[victim] = taken
      if (!safe) return
    }
    const captured = Math.abs(taken)
    const id = (((((from << 7) | to) << 3) | captured) << 6) | (promotion << 3) | type
    moves.push({ piece: LETTERS[type], from, to, captured: LETTERS[captured].trim(), promotion, id })
  }

  for (let from = 0; from < 128; from += 1) {
    if (from & 0x88 || squares[from] * turn <= 0) continue
    const type = squares[from] * turn
    if (type === P) {
      const last = turn > 0 ? 7 : 0
      const push = (to) => {
        if (to >> 4 === last) for (const p of [Q, R, B, N]) add(from, to, p)
        else add(from, to)
      }
      const one = from + turn * 16
      if (!squares[one]) {
        push(one)
        if (from >> 4 === (turn > 0 ? 1 : 6) && !squares[one + turn * 16]) push(one + turn * 16)
      }
      for (const to of [one - 1, one + 1]) {
        if (!(to & 0x88) && (squares[to] * turn < 0 || to === pos.ep)) push(to)
      }
    } else if (type === N || type === K) {
      for (const d of type === N ? KNIGHT : ALL) {
        const to = from + d
        if (!(to & 0x88) && squares[to] * turn <= 0) add(from, to)
      }
    } else {
      for (const d of SLIDES[type]) {
        for (let to = from + d; !(to & 0x88); to += d) {
          if (squares[to] * turn <= 0) add(from, to)
          if (squares[to]) break
        }
      }
    }
  }

  const rights = turn > 0 ? pos.rights : pos.rights >> 2
  if (rights & 3 && !inCheck) {
    const free = (...list) => list.every((s) => !squares[s])
    if (rights & 1 && free(king + 1, king + 2) && !attacked(squares, king + 1, -turn)) add(king, king + 2)
    if (rights & 2 && free(king - 1, king - 2, king - 3) && !attacked(squares, king - 1, -turn)) add(king, king - 2)
  }
  return moves
}
