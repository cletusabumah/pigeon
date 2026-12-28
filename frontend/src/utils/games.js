import { openingKeyFromMoves } from './pgnReplay.js'

/** What White and Black get for each result. An unfinished game (*) is not here. */
export const POINTS = { '1-0': [1, 0], '0-1': [0, 1], '1/2-1/2': [0.5, 0.5] }
export const NO_EVENT = 'Unsorted'

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

/** The moves of a PGN that Pigeon wrote. Much faster than playing it through, so fine for long lists. */
export function sansOf(pgn) {
  return pgn
    .replace(/^\[.*\]\s*$/gm, '')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\d+\.+/g, ' ')
    .split(/\s+/)
    .filter((word) => word && word !== '*' && !POINTS[word])
}

/** The date in a PGN as 2026-12-28, as far as it is known. */
function dateOf(pgn) {
  const [, date = ''] = pgn.match(/^\[Date "([^"]*)"\]/m) ?? []
  return date.replace(/\./g, '-').replace(/-\?\?/g, '').replace(/^\?+$/, '')
}

/** The checked games of the archive as the lists show them, latest first. */
export function describeGames({ events, games, players }) {
  const eventNames = new Map(events.map((e) => [e.id, e.name]))
  return games
    .filter((g) => g.status === 'verified' && g.pgn)
    .map((g) => ({
      id: g.id,
      pgn: g.pgn,
      white: players[g.white_player_id]?.name || '?',
      black: players[g.black_player_id]?.name || '?',
      event: eventNames.get(g.event_id) || NO_EVENT,
      result: g.result || '*',
      round: g.round,
      board: g.board,
      date: dateOf(g.pgn),
      sans: sansOf(g.pgn),
      savedAt: g.created_at,
    }))
    .sort((a, b) => (b.date || b.savedAt).localeCompare(a.date || a.savedAt))
}

/**
 * The tournament that would have no games left without this one, or nothing if it has others.
 * A list, because the server can have several entries by the same name.
 */
export function emptiedBy(id, { events, games }) {
  const nameOf = (game) => events.find((e) => e.id === game?.event_id)?.name
  const name = nameOf(games.find((g) => g.id === id))
  if (!name || games.some((g) => g.id !== id && nameOf(g) === name)) return []
  return events.filter((e) => e.name === name)
}

/** A date as people write it where they live. Often only the year of a game is known. */
export function showDate(date) {
  const [year, month, day] = date.split('-').map(Number)
  if (!day) return date
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

const same = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase()

/** Which side this player had: 0 for White, 1 for Black, or null if the game is not theirs. */
export function sideOf(game, name) {
  if (same(game.white, name)) return 0
  return same(game.black, name) ? 1 : null
}

/** 'won', 'drew' or 'lost', or null if the player did not take part or the result is not known. */
export function outcomeFor(game, name) {
  const points = POINTS[game.result]?.[sideOf(game, name)]
  return { 1: 'won', 0.5: 'drew', 0: 'lost' }[points] ?? null
}

/** A player's results. Points count as in a tournament: a draw is half a point. */
export function statsFor(games, name) {
  const add = (tally, outcome) => {
    tally.games += 1
    tally[outcome] += 1
    tally.points += { won: 1, drew: 0.5, lost: 0 }[outcome]
  }
  const empty = () => ({ games: 0, won: 0, drew: 0, lost: 0, points: 0 })
  const all = empty()
  const sides = [empty(), empty()]
  const byEvent = {}
  const byOpponent = {}
  const openings = [{}, {}]
  for (const game of games) {
    const side = sideOf(game, name)
    if (side === null) continue
    const opening = openingKeyFromMoves(game.sans, side ? 'black' : 'white')
    openings[side][opening] = (openings[side][opening] || 0) + 1
    const outcome = outcomeFor(game, name)
    if (!outcome) continue
    const opponent = side ? game.white : game.black
    for (const tally of [all, sides[side], (byEvent[game.event] ??= empty()), (byOpponent[opponent] ??= empty())]) add(tally, outcome)
  }
  const ranked = (tallies, score) =>
    Object.entries(tallies)
      .map(([title, tally]) => ({ name: title, ...tally }))
      .sort((a, b) => score(b) - score(a) || b.games - a.games)
  const top = (counts) =>
    Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
  const lead = (t) => t.won - t.lost
  return {
    ...all,
    asWhite: sides[0],
    asBlack: sides[1],
    bestEvent: ranked(byEvent, (t) => t.points / t.games).find((t) => t.points > 0),
    bestOpponent: ranked(byOpponent, lead).find((t) => lead(t) > 0 && t.name !== '?'),
    openings: { white: top(openings[0]), black: top(openings[1]) },
  }
}
