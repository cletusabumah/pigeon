import { Chess } from 'chess.js'
import { POINTS } from './games.js'

// Below this, the backend's reader was guessing (see docs/what_we_learned.md, week 3).
const LOW_CONFIDENCE = 0.6

export const BLANK_SHEET = { tournament: '', section: '', round: '', board: '', date: '', white: '', black: '', result: '*' }

/** A result as PGNs have it. Some programs and sheets write a draw in other ways. */
function resultOf(text) {
  const result = text?.trim()
  if (/^(1\/2|½|0[.,]5)/.test(result)) return '1/2-1/2'
  return POINTS[result] ? result : '*'
}

/** The date in a PGN as 2026-12-28. Some programs leave out the zeros. Empty if there is no such day, or only the year is known. */
function dayOf(text) {
  const parts = text?.match(/^([1-9]\d{3})\D(\d\d?)\D(\d\d?)$/)
  if (!parts) return ''
  const date = parts.slice(1).map((n) => n.padStart(2, '0')).join('-')
  const time = Date.parse(date)
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(date) ? date : ''
}

/** A scanned game as the review screen uses it; its moves still have to be checked. */
export function reviewToLocalGame(review) {
  const game = { id: review.game_id, photo: review.scoresheet_url }
  if (review.draft) return { ...review.draft, ...game }
  const moves = review.moves
    .flatMap((pair) => [pair.white, pair.black])
    .map((move) => ({
      raw: move?.san || '',
      unsure: move?.confidence != null && move.confidence < LOW_CONFIDENCE,
    }))
  while (moves.length && !moves.at(-1).raw) moves.pop()
  return {
    ...game,
    tournament: review.header.event?.value || '',
    date: review.header.date?.value || '',
    round: review.header.round?.value || '',
    board: review.header.board?.value || '',
    section: review.header.section?.value || '',
    white: review.header.white?.value || '',
    black: review.header.black?.value || '',
    result: resultOf(review.header.result?.value),
    moves,
  }
}

export function localGameToPayload(game) {
  return {
    moves: game.moves.map((m, i) => ({ ply: i + 1, san: m.san })),
    result: game.result,
    white_name: game.white || null,
    black_name: game.black || null,
    event_name: game.tournament || null,
    board: game.board ? parseInt(game.board, 10) || null : null,
    section: game.section || null,
  }
}

export function pgnToLocalGame(pgnText) {
  const chess = new Chess()
  try {
    chess.loadPgn(pgnText)
    const history = chess.history()
    if (!history.length) return null
    const headers = chess.header()
    const known = (value) => (value && !value.includes('?') ? value : '')
    return {
      tournament: known(headers.Event),
      date: dayOf(headers.Date),
      round: known(headers.Round),
      white: known(headers.White),
      black: known(headers.Black),
      result: resultOf(headers.Result),
      board: known(headers.Board),
      section: known(headers.Section),
      moves: history.map((san) => ({ raw: san, san, status: 'ok', suggestions: [] })),
    }
  } catch {
    return null
  }
}

export function gameToPgn(game) {
  const headers = [
    ['Event', game.tournament || '?'],
    ['Site', '?'],
    ['Date', (game.date || '????.??.??').replace(/-/g, '.')],
    ['Round', game.round || '?'],
    ['White', game.white || '?'],
    ['Black', game.black || '?'],
    ['Result', game.result || '*'],
  ]
  if (game.board) headers.push(['Board', String(game.board)])
  if (game.section) headers.push(['Section', game.section])
  const clean = (value) => String(value).replace(/["\\]/g, "'")
  let out = `${headers.map(([k, v]) => `[${k} "${clean(v)}"]`).join('\n')}\n\n`
  let line = ''
  for (let i = 0; i < game.moves.length; i += 1) {
    if (i % 2 === 0) line += `${i / 2 + 1}. `
    line += `${game.moves[i].san || game.moves[i].raw} `
    if (line.length > 70) {
      out += `${line.trim()}\n`
      line = ''
    }
  }
  out += `${line.trim()} ${game.result || '*'}`
  return out
}

export function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
