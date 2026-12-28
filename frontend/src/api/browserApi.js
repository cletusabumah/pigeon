/**
 * The calls of the server API in client.js, answered from this browser's own storage.
 * Used on GitHub Pages, where there is no server to keep games on. With the backend, it keeps
 * the games that were read or pasted here until they are saved.
 */
import { Chess } from 'chess.js'
import { PROVIDER, SCAN_URL, USES_SCAN_SERVICE } from '../config'
import { readHere } from '../scan/readHere'
import { readSheet, toCells } from '../scan/readSheet'
import { BLANK_SHEET, gameToPgn } from '../utils/chessMoves'
import { emptiedBy } from '../utils/games'

const CODE_KEY = 'pigeon_scan_code'
export function getScanCode() {
  try {
    return localStorage.getItem(CODE_KEY) || ''
  } catch {
    return '' // the browser blocks site data; the Archive tab explains
  }
}
export const setScanCode = (code) => localStorage.setItem(CODE_KEY, code.trim())

let opening
function database() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('pigeon', 1)
    request.onupgradeneeded = () => {
      for (const store of ['games', 'events', 'photos']) request.result.createObjectStore(store, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('This browser will not let Pigeon store games.'))
  })
  return opening
}

/** Runs one transaction and resolves with the result of the request that `action` returns. */
async function run(store, mode, action) {
  const db = await database()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, mode)
    const request = action(transaction.objectStore(store))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(transaction.error || new Error('Could not save in this browser.'))
  })
}
const all = (store) => run(store, 'readonly', (s) => s.getAll())
const get = (store, id) => run(store, 'readonly', (s) => s.get(id))
const put = (store, value) => run(store, 'readwrite', (s) => s.put(value))
const remove = (store, id) => run(store, 'readwrite', (s) => s.delete(id))

/** Reads and writes in one transaction, so that two changes at once cannot undo each other. */
const change = (id, edit) =>
  run('games', 'readwrite', (s) => {
    const request = s.get(id)
    request.onsuccess = () => request.result && s.put(edit(request.result))
    return request
  })

// Photos are kept as plain bytes: Safari cannot store a Blob in private browsing.
const asPhoto = (bytes) => new Blob([bytes], { type: 'image/jpeg' })

async function readWithClaude(photo, onProgress) {
  const sheet = await readSheet(photo, { url: SCAN_URL, code: getScanCode(), onProgress })
  const { first, cells } = toCells(sheet)
  if (first > 1) throw new Error(`This sheet starts at move ${first}. Pigeon can only check games from move 1 so far.`)
  return {
    tournament: sheet.event || '',
    section: sheet.section || '',
    round: sheet.round || '',
    board: sheet.board || '',
    date: /^\d{4}-\d{2}-\d{2}$/.test(sheet.date) ? sheet.date : '',
    white: sheet.white || '',
    black: sheet.black || '',
    result: sheet.result,
    moves: cells,
  }
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
const newest = (a, b) => b.created_at.localeCompare(a.created_at)

async function newGame(fields = {}) {
  const game = { id: newId(), status: 'needs_review', created_at: new Date().toISOString(), result: '*', pgn: null, ...fields }
  await put('games', game)
  return game
}

export const browserApi = {
  async health() {
    await database()
    return { ocr_provider: PROVIDER }
  },

  listEvents: async () => (await all('events')).sort(newest),
  async createEvent({ name }) {
    const event = { id: newId(), name, created_at: new Date().toISOString() }
    await put('events', event)
    return event
  },

  // A player is just a name here, so the name doubles as the id.
  async listPlayers() {
    const names = (await all('games')).flatMap((g) => [g.white_player_id, g.black_player_id])
    return [...new Set(names.filter(Boolean))].map((name) => ({ id: name, name }))
  },

  async listGames({ game_status: status } = {}) {
    return (await all('games')).filter((g) => !status || g.status === status).sort(newest)
  },
  getGame: (id) => get('games', id),
  createGame: newGame,
  /** Its photo goes too, and its tournament if no other game is in there. */
  async deleteGame(id) {
    const game = await get('games', id)
    if (!game) return
    await remove('games', id)
    if (game.photo_id) await remove('photos', game.photo_id)
    // Asked only now, because another game may be deleted at the same time.
    for (const event of emptiedBy(game, { events: await all('events'), games: await all('games') })) await remove('events', event.id)
  },

  async upload(photo) {
    const id = newId()
    await put('photos', { id, bytes: await photo.arrayBuffer() })
    return { id }
  },
  async processUpload(id, { onProgress } = {}) {
    try {
      const photo = asPhoto((await get('photos', id)).bytes)
      const draft = USES_SCAN_SERVICE
        ? await readWithClaude(photo, onProgress)
        : { ...BLANK_SHEET, moves: await readHere(photo, { onProgress }) }
      return { id, game_id: (await newGame({ photo_id: id, draft })).id }
    } catch (error) {
      await remove('photos', id)
      throw error
    }
  },

  async getReview(id) {
    const { draft, photo_id: photo } = await get('games', id)
    const stored = photo && (await get('photos', photo))
    const file = stored ? asPhoto(stored.bytes) : null
    return { game_id: id, draft, file, scoresheet_url: file && URL.createObjectURL(file) }
  },
  /** Keeps unfinished corrections, because phones often reload a page after switching apps. */
  saveDraft: (id, draft) => change(id, (game) => (game.status === 'needs_review' ? { ...game, draft } : game)),

  async updateMoves(id, body) {
    const eventName = body.event_name?.trim()
    const known = (await all('events')).find((e) => e.name.toLowerCase() === eventName?.toLowerCase())
    const event = known ?? (eventName ? await browserApi.createEvent({ name: eventName }) : null)
    await change(id, (game) => ({
      ...game,
      event_id: event?.id ?? null,
      white_player_id: body.white_name?.trim() || null,
      black_player_id: body.black_name?.trim() || null,
      round: body.round,
      board: body.board,
      section: body.section,
      date: body.date,
      result: body.result,
      sans: body.moves.map((m) => m.san),
    }))
  },
  async verifyGame(id) {
    const game = await get('games', id)
    const event = game.event_id && (await get('events', game.event_id))
    const chess = new Chess()
    game.sans.forEach((san) => chess.move(san)) // throws if a move is not legal
    const pgn = gameToPgn({
      tournament: event?.name,
      date: game.date,
      round: game.round,
      board: game.board,
      section: game.section,
      white: game.white_player_id,
      black: game.black_player_id,
      result: game.result,
      moves: chess.history().map((san) => ({ san })),
    })
    await change(id, (current) => ({ ...current, status: 'verified', pgn, draft: undefined, sans: undefined }))
    // Ask the browser not to clear these games when it runs low on space.
    navigator.storage?.persist?.()
  },
  exportPgn: async (id) => (await get('games', id)).pgn,
}
