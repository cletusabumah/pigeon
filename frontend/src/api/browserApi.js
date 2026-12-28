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
import { madeAt, newId } from '../utils/ids'
import { tellOtherTabs } from '../utils/otherTabs'
import { changedElsewhere } from '../utils/saveGame'

const DAY = 24 * 60 * 60 * 1000
const CODE_KEY = 'pigeon_scan_code'
export function getScanCode() {
  try {
    return localStorage.getItem(CODE_KEY) || ''
  } catch {
    return '' // the browser blocks site data; the Archive tab explains
  }
}
export const setScanCode = (code) => localStorage.setItem(CODE_KEY, code.trim())

const STORES = ['games', 'events', 'photos']

let opening
function database() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open('pigeon', 1)
      request.onupgradeneeded = () => STORES.forEach((store) => request.result.createObjectStore(store, { keyPath: 'id' }))
      request.onsuccess = () => {
        request.result.onclose = () => (opening = null)
        resolve(request.result)
      }
      request.onerror = () => reject(new Error('This browser will not let Pigeon store games.'))
    })
    opening.catch(() => (opening = null)) // the next call tries again
  }
  return opening
}

async function runOnce(steps, mode) {
  const transaction = (await database()).transaction(STORES, mode)
  const finished = new Promise((resolve, reject) => {
    transaction.oncomplete = resolve
    transaction.onabort = () => reject(transaction.error || new Error('Could not save in this browser.'))
  })
  const ask = (store, action) =>
    new Promise((resolve) => {
      const request = action(transaction.objectStore(store))
      request.onsuccess = () => resolve(request.result)
    })
  const work = steps(ask).catch((error) => {
    transaction.abort()
    throw error
  })
  return (await Promise.all([work, finished]))[0]
}

/**
 * Runs several steps in one transaction: either all of them happen or none, and no other tab gets in between.
 * `steps` may wait only for what it asks for. Otherwise the browser ends the transaction too early.
 */
async function atOnce(steps, mode = 'readwrite') {
  const result = await runOnce(steps, mode).catch((error) => {
    if (error.name === 'QuotaExceededError') throw new Error('There is no room left for this. Free some space on this device.')
    if (!['InvalidStateError', 'UnknownError'].includes(error.name)) throw error
    // Phones sometimes cut the connection of a page that was in the background. A new one works.
    opening = null
    return runOnce(steps, mode)
  })
  if (mode === 'readwrite') tellOtherTabs()
  return result
}

const all = (store) => atOnce((ask) => ask(store, (s) => s.getAll()), 'readonly')

/** Games from earlier versions of Pigeon have no `version` yet. */
const complete = (game) => game && { version: 'first', ...game }
const findGame = async (ask, id) => complete(await ask('games', (s) => s.get(id)))

/** Whether a game still waits in Review as a tab knows it. `versions` are all that the tab has seen or made. */
const isUpToDate = (game, versions) => game?.status === 'needs_review' && versions.includes(game.version)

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

const newest = (a, b) => b.created_at.localeCompare(a.created_at)

/** A game that waits in Review. Its `draft` is what the review screen shows, and every correction gives it a new `version`. */
const blankGame = (fields) => ({
  id: newId(),
  status: 'needs_review',
  created_at: new Date().toISOString(),
  result: '*',
  pgn: null,
  version: newId(),
  ...fields,
})
const blankEvent = (name) => ({ id: newId(), name, created_at: new Date().toISOString() })

/** Its photo goes too, and its tournament if no other game is in there. */
async function erase(game, ask) {
  await ask('games', (s) => s.delete(game.id))
  if (game.photo_id) await ask('photos', (s) => s.delete(game.photo_id))
  const left = { events: await ask('events', (s) => s.getAll()), games: await ask('games', (s) => s.getAll()) }
  for (const event of emptiedBy(game, left)) await ask('events', (s) => s.delete(event.id))
}

export const browserApi = {
  async health() {
    await database()
    return { ocr_provider: PROVIDER }
  },

  listEvents: async () => (await all('events')).sort(newest),
  async createEvent({ name }) {
    const event = blankEvent(name)
    await atOnce((ask) => ask('events', (s) => s.put(event)))
    return event
  },

  // A player is just a name here, so the name doubles as the id.
  async listPlayers() {
    const names = (await all('games')).flatMap((g) => [g.white_player_id, g.black_player_id])
    return [...new Set(names.filter(Boolean))].map((name) => ({ id: name, name }))
  },

  async listGames({ game_status: status } = {}) {
    return (await all('games')).filter((g) => !status || g.status === status).map(complete).sort(newest)
  },
  getGame: (id) => atOnce((ask) => findGame(ask, id), 'readonly'),
  /** Another tab may have stored the same one just before. Then that one stays. */
  createGame: (fields) =>
    atOnce(async (ask) => {
      const game = blankGame(fields)
      const known = await findGame(ask, game.id)
      if (!known) await ask('games', (s) => s.put(game))
      return known ?? game
    }),
  /** With `versions`, a game that another tab has corrected in the meantime stays. */
  deleteGame: (id, versions) =>
    atOnce(async (ask) => {
      const game = await findGame(ask, id)
      if (game && (!versions || versions.includes(game.version))) await erase(game, ask)
    }),
  /** For a game that is still being checked. If another tab has saved it, it stays there, and this says true. */
  discardGame: (id) =>
    atOnce(async (ask) => {
      const game = await findGame(ask, id)
      const saved = game?.status === 'verified'
      if (game && !saved) await erase(game, ask)
      return saved
    }),

  /** Stores a photo together with what was read from it. So if it cannot be read, or Pigeon is closed, nothing stays behind. */
  async readPhoto(photo, { onProgress } = {}) {
    await database() // it would be a pity to find out only after the reading
    const draft = USES_SCAN_SERVICE
      ? await readWithClaude(photo, onProgress)
      : { ...BLANK_SHEET, moves: await readHere(photo, { onProgress }) }
    const bytes = await photo.arrayBuffer()
    const game = blankGame({ photo_id: newId(), draft })
    await atOnce(async (ask) => {
      await ask('photos', (s) => s.put({ id: game.photo_id, bytes }))
      await ask('games', (s) => s.put(game))
    })
    return game.id
  },

  /** Earlier versions stored a photo first. It stayed behind if Pigeon was closed before the photo was read. */
  removeStrayPhotos: () =>
    atOnce(async (ask) => {
      const used = new Set((await ask('games', (s) => s.getAll())).map((g) => g.photo_id))
      const ids = await ask('photos', (s) => s.getAllKeys())
      const stray = ids.filter((id) => !used.has(id) && madeAt(id) < Date.now() - DAY)
      for (const id of stray) await ask('photos', (s) => s.delete(id))
    }),

  async getReview(id) {
    const [game, photo] = await atOnce(async (ask) => {
      const found = await findGame(ask, id)
      return [found, found?.photo_id && (await ask('photos', (s) => s.get(found.photo_id)))]
    }, 'readonly')
    if (!game) throw new Error('This game is not here any more.')
    const { draft, version, remote, sent, photo_url: url } = game
    const file = photo ? asPhoto(photo.bytes) : null
    return { game_id: id, draft, version, remote, sent, file, scoresheet_url: file ? URL.createObjectURL(file) : url }
  },
  /** Keeps unfinished corrections, because phones often reload a page after switching apps. */
  saveDraft: (id, draft, version) =>
    atOnce(async (ask) => {
      const game = await findGame(ask, id)
      if (game?.status === 'needs_review') await ask('games', (s) => s.put({ ...game, draft, version }))
    }),
  /** Notes that a game is on its way to the server. False if it is not `versions` any more, but what another tab made of it. */
  markSent: (id, versions, sent = true) =>
    atOnce(async (ask) => {
      const game = await findGame(ask, id)
      if (!isUpToDate(game, versions)) return false
      await ask('games', (s) => s.put({ ...game, sent }))
      return true
    }),

  /** In one step, so that a tab closed in the middle of it leaves no half saved game. */
  async archiveGame(id, { moves, event_name: name, white_name: white, black_name: black, ...sheet }, versions) {
    const chess = new Chess()
    moves.forEach((san) => chess.move(san)) // throws if a move is not legal
    const played = chess.history().map((san) => ({ san }))
    await atOnce(async (ask) => {
      const game = await findGame(ask, id)
      if (versions && !isUpToDate(game, versions)) throw changedElsewhere()
      const known = (await ask('events', (s) => s.getAll())).find((e) => e.name.toLowerCase() === name?.toLowerCase())
      const event = known ?? (name ? blankEvent(name) : null)
      if (event && !known) await ask('events', (s) => s.put(event))
      const saved = {
        ...(game ?? blankGame({ id })), // there is none if it could not be stored before
        ...sheet,
        status: 'verified',
        draft: undefined,
        event_id: event?.id ?? null,
        white_player_id: white,
        black_player_id: black,
        pgn: gameToPgn({ ...sheet, white, black, tournament: event?.name, moves: played }),
      }
      await ask('games', (s) => s.put(saved))
    })
    // Ask the browser not to clear these games when it runs low on space.
    navigator.storage?.persist?.()
  },
  exportPgn: async (id) => (await browserApi.getGame(id)).pgn,
}
