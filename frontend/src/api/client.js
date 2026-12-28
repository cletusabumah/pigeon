import { ON_PAGES } from '../config'
import { tellOtherTabs } from '../utils/otherTabs'
import { browserApi } from './browserApi'

const TOKEN_KEY = 'pigeon_token'
const USER_KEY = 'pigeon_user'
const MINUTE = 60_000

export function getToken() {
  return localStorage.getItem(TOKEN_KEY)
}

export function getStoredUser() {
  const raw = localStorage.getItem(USER_KEY)
  return raw ? JSON.parse(raw) : null
}

export function setAuth(token, user) {
  localStorage.setItem(TOKEN_KEY, token)
  localStorage.setItem(USER_KEY, JSON.stringify(user))
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
}

async function request(path, { timeout = MINUTE, ...options } = {}) {
  const headers = { ...(options.headers || {}) }
  const token = getToken()
  if (token && token !== 'local-dev') {
    headers.Authorization = `Bearer ${token}`
  }

  if (options.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
  }

  const signal = AbortSignal.timeout?.(timeout) // older browsers wait as long as it takes
  const response = await fetch(path, { ...options, headers, signal }).catch((error) => {
    throw new Error(error.name === 'TimeoutError' ? 'The server does not answer. Try again.' : 'The server cannot be reached.')
  })

  if (response.status === 401 && token && token !== 'local-dev') {
    clearAuth()
    window.location.href = '/login'
    throw new Error('Session expired')
  }

  if (!response.ok) {
    let detail = response.statusText
    try {
      const data = await response.json()
      detail = data.detail || detail
      if (Array.isArray(detail)) detail = detail.map(({ loc, msg }) => `${loc.at(-1)}: ${msg}`).join(', ')
    } catch {
      /* plain text error */
    }
    throw Object.assign(new Error(detail), { status: response.status })
  }

  if (options.method) tellOtherTabs() // it was more than a question
  if (response.status === 204) return null // done, and nothing to say

  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    return response.json()
  }
  return response.text()
}

const serverApi = {
  health: () => request('/health'),

  register: (body) => request('/api/v1/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: (body) => request('/api/v1/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  me: () => request('/api/v1/auth/me'),

  listEvents: () => request('/api/v1/events'),
  createEvent: (body) => request('/api/v1/events', { method: 'POST', body: JSON.stringify(body) }),
  getEvent: (id) => request(`/api/v1/events/${id}`),

  listPlayers: () => request('/api/v1/players'),

  listGames: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== ''))
    ).toString()
    return request(`/api/v1/games${qs ? `?${qs}` : ''}`)
  },
  searchGames: (params = {}) => {
  const qs = new URLSearchParams(
    Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== ''))
  ).toString()
  return request(`/api/v1/games/search${qs ? `?${qs}` : ''}`)
  },
  getGame: (id) => request(`/api/v1/games/${id}`),
  createGame: (body) => request('/api/v1/games', { method: 'POST', body: JSON.stringify(body) }),
  /**
   * Sent again with the same id, for example because the answer got lost, it is still one game. This fails if the
   * archive has another version than the PGN that it `replaces`, and with `unsavedOnly` also if the game was discarded.
   */
  archiveGame: (id, sheet, { photo, unsavedOnly, replaces }) => {
    const form = new FormData()
    form.append('game', JSON.stringify({ ...sheet, replaces }))
    if (photo) form.append('photo', photo, 'scoresheet.jpg')
    const path = `/api/v1/games/${id}${unsavedOnly ? '?unsaved_only=true' : ''}`
    return request(path, { method: 'PUT', body: form, timeout: 3 * MINUTE })
  },
  /** If it was deleted somewhere else already, that is fine too. */
  deleteGame: async (id) => {
    try {
      await request(`/api/v1/games/${id}`, { method: 'DELETE' })
    } catch (error) {
      if (error.status !== 404) throw error
    }
  },
  /** For a game that is still being checked. If it is in the archive already, it stays there, and this says true. */
  discardGame: async (id) => {
    try {
      await request(`/api/v1/games/${id}?unsaved_only=true`, { method: 'DELETE' })
    } catch (error) {
      if (error.status === 409) return true
      if (error.status !== 404) throw error // 404: it was deleted somewhere else
    }
    return false
  },
  getReview: (id) => request(`/api/v1/games/${id}/review`),
  updateMoves: (id, body) =>
    request(`/api/v1/games/${id}/moves`, { method: 'PATCH', body: JSON.stringify(body) }),
  verifyGame: (id) => request(`/api/v1/games/${id}/verify`, { method: 'POST' }),
  exportPgn: (id) => request(`/api/v1/games/${id}/pgn`),

  upload: (file) => {
    const form = new FormData()
    form.append('file', file)
    return request('/api/v1/uploads', { method: 'POST', body: form })
  },
  processUpload: (id) => request(`/api/v1/uploads/${id}/process`, { method: 'POST', timeout: 5 * MINUTE }),
  /** Reads a photo on the server and gives the id of its game. As with a game, sending it again is safe. */
  readPhoto: async (photo, { scanId }) => {
    const form = new FormData()
    form.append('photo', photo, 'scoresheet.jpg')
    return (await request(`/api/v1/scans/${scanId}`, { method: 'PUT', body: form, timeout: 5 * MINUTE })).game_id
  },
  /** The id of the game that a photo was read into, although no answer came. Nothing if the server has not read it. */
  gameOfScan: (scanId) => request(`/api/v1/uploads/${scanId}`).then((photo) => photo.game_id, () => null),
}

export const api = ON_PAGES ? browserApi : serverApi
