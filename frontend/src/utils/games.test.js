import assert from 'node:assert/strict'
import { test } from 'node:test'
import { describeGames, emptiedBy, outcomeFor, sansOf, statsFor } from './games.js'

const pgn = (moves, date = '????.??.??') => `[Event "Club night"]\n[Date "${date}"]\n[Result "1-0"]\n\n${moves}`
const game = (white, black, result, more) => ({ white, black, result, event: 'Club night', sans: ['e4', 'e5', 'Nf3'], ...more })

test('reads the moves of a PGN without the numbers, comments and the result', () => {
  assert.deepEqual(sansOf(pgn('1. e4 {best} e5 2. Nf3 Nc6\n3. Bb5 a6 1/2-1/2')), ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'])
  assert.deepEqual(sansOf(pgn('1.O-O-O Rd1+ 12...e8=Q *')), ['O-O-O', 'Rd1+', 'e8=Q'])
})

test('lists checked games with their names, latest first', () => {
  const saved = (id, more) => ({ id, status: 'verified', created_at: '2026-12-28T10:00:00Z', white_player_id: 'a', black_player_id: null, event_id: null, ...more })
  const list = describeGames({
    events: [{ id: 'e', name: 'Mombasa Open' }],
    players: { a: { name: 'Amina' } },
    games: [
      saved('old', { pgn: pgn('1. e4 1-0', '2024.03.29'), event_id: 'e' }),
      saved('waiting', { status: 'needs_review', pgn: null }),
      saved('new', { pgn: pgn('1. d4 1-0', '2025.??.??') }),
    ],
  })
  assert.deepEqual(list.map((g) => [g.id, g.date, g.event]), [
    ['new', '2025', 'Unsorted'],
    ['old', '2024-03-29', 'Mombasa Open'],
  ])
  assert.deepEqual([list[1].white, list[1].black], ['Amina', '?'])
})

test('knows how a game ended for a player', () => {
  assert.equal(outcomeFor(game('Amina', 'Brian', '1-0'), ' amina '), 'won')
  assert.equal(outcomeFor(game('Amina', 'Brian', '1-0'), 'Brian'), 'lost')
  assert.equal(outcomeFor(game('Amina', 'Brian', '1/2-1/2'), 'Brian'), 'drew')
  assert.equal(outcomeFor(game('Amina', 'Brian', '*'), 'Amina'), null)
  assert.equal(outcomeFor(game('Amina', 'Brian', '1-0'), 'Chao'), null)
  assert.equal(outcomeFor(game('Amina', 'Brian', '1-0'), ''), null)
})

test('counts a draw as half a point, for each color too', () => {
  const stats = statsFor(
    [
      game('Amina', 'Brian', '1-0'),
      game('Amina', 'Chao', '1/2-1/2', { event: 'Mombasa Open' }),
      game('Brian', 'Amina', '1-0', { event: 'Mombasa Open' }),
      game('Amina', 'Brian', '*'),
      game('Brian', 'Chao', '1-0'),
    ],
    'Amina'
  )
  assert.deepEqual([stats.games, stats.won, stats.drew, stats.lost, stats.points], [3, 1, 1, 1, 1.5])
  assert.deepEqual([stats.asWhite.points, stats.asWhite.games], [1.5, 2])
  assert.deepEqual([stats.asBlack.points, stats.asBlack.games], [0, 1])
  assert.equal(stats.bestEvent.name, 'Club night')
  assert.equal(stats.bestOpponent, undefined) // one win and one loss is no lead
  assert.deepEqual(stats.openings.white, [['e4 Nf3', 3]])
  assert.deepEqual(stats.openings.black, [['e5', 1]])
})

test('has no results for someone who is in no game', () => {
  const stats = statsFor([game('Amina', 'Brian', '1-0')], 'Chao')
  assert.equal(stats.games, 0)
  assert.equal(stats.bestEvent, undefined)
  assert.deepEqual(stats.openings, { white: [], black: [] })
})

test('knows which tournament a deleted game leaves empty', () => {
  const events = [{ id: 1, name: 'Club night' }, { id: 2, name: 'Club night' }, { id: 3, name: 'Mombasa Open' }]
  const games = [{ id: 'a', event_id: 1 }, { id: 'b', event_id: 2 }, { id: 'c', event_id: 3 }, { id: 'd', event_id: null }]
  const [a, , c, d] = games
  assert.deepEqual(emptiedBy(c, { events, games }), [events[2]])
  assert.deepEqual(emptiedBy(a, { events, games }), []) // b is in Club night as well
  assert.deepEqual(emptiedBy(a, { events, games: [a, c, d] }), events.slice(0, 2))
  assert.deepEqual(emptiedBy(a, { events, games: [] }), events.slice(0, 2)) // the same once it is deleted
  assert.deepEqual(emptiedBy(d, { events, games }), [])
})
