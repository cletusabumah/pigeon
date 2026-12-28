import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api/client'
import { ON_PAGES, PROVIDER } from '../config'
import { reconstruct } from '../scan/inBackground'
import { prepareImage } from '../scan/prepareImage'
import { readHere } from '../scan/readHere'
import { BLANK_SHEET, reviewToLocalGame } from '../utils/chessMoves'

const PROFILE_KEY = 'pigeon_profile'

const defaultProfile = {
  name: '',
  fide_id: '',
  fide_rating: '',
  chesscom: '',
  chesscom_rating: '',
  lichess: '',
  lichess_rating: '',
}

const newId = () => Math.random().toString(36).slice(2)
const isOpen = (move) => move.status === 'problem' || move.status === 'pending'

const PigeonContext = createContext(null)

function loadProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_KEY)
    return raw ? { ...defaultProfile, ...JSON.parse(raw) } : { ...defaultProfile }
  } catch {
    return { ...defaultProfile }
  }
}

export function PigeonProvider({ children }) {
  const [tab, setTab] = useState('scan')
  const [toast, setToast] = useState(null)
  const [provider, setProvider] = useState(PROVIDER) // how photos are read
  const [pendingImages, setPendingImages] = useState([])
  const [reviewGames, setReviewGames] = useState([])
  const [opening, setOpening] = useState(true) // until the games left from last time are here
  const [profile, setProfile] = useState(loadProfile)
  const [backendOnline, setBackendOnline] = useState(null)
  const [archive, setArchive] = useState({ events: [], games: [], players: {} })
  const [activeEvent, setActiveEvent] = useState(null)
  const seenGames = useRef(new Set()) // opened, saved or discarded here, so not to be synced again
  const latestCheck = useRef(new Map()) // the most recent check of each game wins
  const savedDrafts = useRef(new Map())
  const polling = useRef(null) // the check for new scans that is running, if any

  const showToast = useCallback((msg) => {
    setToast(msg)
    setTimeout(() => setToast(null), 4000)
  }, [])

  const checkBackend = useCallback(async () => {
    try {
      setProvider((await api.health()).ocr_provider)
      setBackendOnline(true)
    } catch {
      setBackendOnline(false)
    }
  }, [])

  useEffect(() => {
    checkBackend()
  }, [checkBackend])

  /** Puts a scanned game in the review queue, with every move checked against the others. */
  const openForReview = useCallback(async (gameId) => {
    seenGames.current.add(gameId)
    try {
      const game = reviewToLocalGame(await api.getReview(gameId))
      game.moves = await reconstruct(game.moves)
      setReviewGames((prev) => (prev.some((g) => g.id === game.id) ? prev : [...prev, game]))
      return game
    } catch (err) {
      seenGames.current.delete(gameId)
      throw err
    }
  }, [])

  const pollReviewQueue = useCallback(() => {
    const poll = async () => {
      try {
        const pending = await api.listGames({ game_status: 'needs_review' })
        const opened = await Promise.allSettled(pending.filter((g) => !seenGames.current.has(g.id)).map((g) => openForReview(g.id)))
        const added = opened.filter((o) => o.status === 'fulfilled').length
        if (added && !ON_PAGES) showToast(`${added} new scan${added === 1 ? '' : 's'} synced from backend`)
      } catch {
        /* quiet */
      }
      polling.current = null
    }
    if (backendOnline) polling.current ??= poll()
    return polling.current
  }, [backendOnline, openForReview, showToast])

  // Also when the app opens, so that the tab shows how many games are waiting.
  useEffect(() => {
    if (!backendOnline) return undefined
    pollReviewQueue().then(() => setOpening(false))
    if (tab !== 'review') return undefined
    const id = setInterval(pollReviewQueue, 7000)
    return () => clearInterval(id)
  }, [tab, backendOnline, pollReviewQueue])

  const loadArchive = useCallback(async () => {
    if (backendOnline !== true) return
    try {
      const [events, games, players] = await Promise.all([
        api.listEvents(),
        api.listGames(),
        api.listPlayers?.() ?? Promise.resolve([]),
      ])
      const playerMap = {}
      players.forEach((p) => {
        playerMap[p.id] = p
      })
      setArchive({ events, games, players: playerMap })
    } catch (err) {
      showToast(`Could not load archive: ${err.message}`)
    }
  }, [backendOnline, showToast])

  useEffect(() => {
    if ((tab === 'archive' || tab === 'dashboard') && backendOnline) {
      loadArchive()
    }
  }, [tab, backendOnline, loadArchive])

  const patchPending = useCallback((id, patch) => {
    setPendingImages((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)))
  }, [])

  /** Looks at a photo right away, so that a bad one can be retaken before it is scanned. */
  const inspect = useCallback(
    async ({ id, file, turns }) => {
      try {
        const { warning } = await prepareImage(file, turns)
        patchPending(id, { warning })
      } catch (err) {
        patchPending(id, { status: 'failed', errorMsg: err.message })
      }
    },
    [patchPending]
  )

  const addPendingFiles = useCallback(
    (files) => {
      const items = Array.from(files).map((file) => ({
        id: newId(),
        file,
        dataUrl: URL.createObjectURL(file),
        turns: 0,
        status: 'pending',
        warning: null,
        errorMsg: null,
      }))
      setPendingImages((prev) => [...prev, ...items])
      items.forEach(inspect)
    },
    [inspect]
  )

  const turnPending = useCallback(
    (item) => {
      const turned = { ...item, turns: (item.turns + 1) % 4 }
      patchPending(item.id, { turns: turned.turns, status: 'pending', errorMsg: null })
      inspect(turned)
    },
    [inspect, patchPending]
  )

  const removePending = useCallback((item) => {
    URL.revokeObjectURL(item.dataUrl)
    setPendingImages((prev) => prev.filter((p) => p.id !== item.id))
  }, [])

  const clearPending = useCallback(() => {
    pendingImages.forEach((p) => URL.revokeObjectURL(p.dataUrl))
    setPendingImages([])
  }, [pendingImages])

  const discardGame = useCallback(
    (id) => {
      const game = reviewGames.find((g) => g.id === id)
      if (game?.backendGameId) api.discardGame?.(game.backendGameId)
      setReviewGames((prev) => prev.filter((g) => g.id !== id))
    },
    [reviewGames]
  )

  /** Reads one photo and puts the game in the review queue. */
  const scan = useCallback(
    async (photo, onProgress) => {
      if (provider === 'pigeon' && !ON_PAGES) {
        // The server cannot keep unfinished scans of this kind, so it gets the photo on saving.
        const moves = await reconstruct(await readHere(photo, { onProgress }))
        const game = { ...BLANK_SHEET, id: newId(), moves, photo: URL.createObjectURL(photo), photoFile: photo }
        setReviewGames((prev) => [...prev, game])
        return game
      }
      const upload = await api.upload(photo)
      const processed = await api.processUpload(upload.id, { onProgress })
      if (!processed.game_id) throw new Error('No moves were extracted from this image')
      return openForReview(processed.game_id)
    },
    [provider, openForReview]
  )

  const processPendingImages = useCallback(async () => {
    let anyAdded = false
    for (const { id, file, turns, status } of pendingImages) {
      if (status !== 'pending' && status !== 'failed') continue
      patchPending(id, { status: 'processing', errorMsg: null, errorCode: null, rows: 0 })
      try {
        const { photo } = await prepareImage(file, turns)
        const game = await scan(photo, (rows) => patchPending(id, { rows }))
        patchPending(id, { status: game.moves.some(isOpen) ? 'flagged' : 'ok' })
        anyAdded = true
      } catch (err) {
        patchPending(id, { status: 'failed', errorMsg: err.message, errorCode: err.code })
      }
    }
    if (anyAdded) setTab('review')
  }, [pendingImages, patchPending, scan])

  const updateReviewGame = useCallback((id, patch) => {
    setReviewGames((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)))
  }, [])

  // Corrections survive a reload where the API can store them (see saveDraft in browserApi.js).
  useEffect(() => {
    if (!api.saveDraft) return
    for (const game of reviewGames) {
      if (!game.backendGameId || savedDrafts.current.get(game.id) === game) continue
      savedDrafts.current.set(game.id, game)
      const { tournament, section, round, board, date, white, black, result, moves } = game
      const draft = { tournament, section, round, board, date, white, black, result, moves }
      api.saveDraft(game.backendGameId, draft).catch((err) => showToast(err.message))
    }
  }, [reviewGames, showToast])

  /** Checks the whole game again after a change: one answer often settles other moves too. */
  const changeMoves = useCallback(
    async (game, moves, { quietly = false } = {}) => {
      const check = {}
      latestCheck.current.set(game.id, check)
      updateReviewGame(game.id, { moves, checking: !quietly })
      try {
        const checked = await reconstruct(moves)
        if (latestCheck.current.get(game.id) === check) updateReviewGame(game.id, { moves: checked, checking: false })
      } catch (err) {
        updateReviewGame(game.id, { checking: false })
        showToast(err.message)
      }
    },
    [showToast, updateReviewGame]
  )
  const setMove = useCallback(
    (game, ply, san) => {
      const answer = (m) => ({ ...m, locked: san, san, status: 'ok', corrected: m.corrected || san !== m.san })
      const moves = game.moves.map((m, i) => (i === ply ? answer(m) : m))
      // Confirming the move that is already there changes no other one, so nobody has to wait.
      const quietly = san === game.moves[ply].san && !moves.some((m) => m.status === 'pending')
      return changeMoves(game, moves, { quietly })
    },
    [changeMoves]
  )
  const addMove = useCallback(
    (game, ply) => {
      const added = { raw: '', san: '', missing: true, status: 'problem' }
      return changeMoves(game, [...game.moves.slice(0, ply), added, ...game.moves.slice(ply)])
    },
    [changeMoves]
  )
  const removeMove = useCallback((game, ply) => changeMoves(game, game.moves.filter((_, i) => i !== ply)), [changeMoves])

  const saveReviewGame = useCallback(
    async (g) => {
      const open = g.moves.filter(isOpen).length
      if (open) {
        showToast(`${open} move${open === 1 ? ' is' : 's are'} still open. Settle the red ones first.`)
        return
      }
      let id = g.backendGameId
      if (!id) {
        id = (await api.createGame({ result: g.result })).id
        seenGames.current.add(id)
        updateReviewGame(g.id, { backendGameId: id, photoFile: null })
        if (g.photoFile) await api.upload(g.photoFile, id)
      }
      const payload = {
        moves: g.moves.map((m, i) => ({ ply: i + 1, san: m.san })),
        result: g.result,
        white_name: g.white,
        black_name: g.black,
        event_name: g.tournament,
        board: g.board ? parseInt(g.board, 10) || null : null,
        section: g.section || null,
        round: g.round ? parseInt(g.round, 10) || null : null,
        date: g.date || null,
      }
      await api.updateMoves(id, payload)
      await api.verifyGame(id)
      setReviewGames((prev) => prev.filter((other) => other.id !== g.id))
      setArchive({ events: [], games: [], players: {} })
      const corrected = g.moves.filter((m) => m.corrected).length
      const work = g.photo ? ` You corrected ${corrected} of ${g.moves.length} moves.` : ''
      showToast(`Saved to ${g.tournament || 'Unsorted'}.${work}`)
    },
    [showToast, updateReviewGame]
  )

  const addReviewGame = useCallback((game) => {
    setReviewGames((prev) => [...prev, { id: newId(), ...game }])
    setTab('review')
  }, [])

  const saveProfile = useCallback(
    (next) => {
      setProfile(next)
      localStorage.setItem(PROFILE_KEY, JSON.stringify(next))
      showToast('Profile saved')
    },
    [showToast]
  )

  const value = useMemo(
    () => ({
      tab,
      setTab,
      toast,
      showToast,
      pendingImages,
      addPendingFiles,
      clearPending,
      turnPending,
      removePending,
      processPendingImages,
      reviewGames,
      opening,
      updateReviewGame,
      setMove,
      addMove,
      removeMove,
      saveReviewGame,
      discardGame,
      addReviewGame,
      provider,
      profile,
      saveProfile,
      backendOnline,
      checkBackend,
      pollReviewQueue,
      archive,
      loadArchive,
      activeEvent,
      setActiveEvent,
    }),
    [
      tab,
      toast,
      showToast,
      pendingImages,
      addPendingFiles,
      clearPending,
      turnPending,
      removePending,
      processPendingImages,
      reviewGames,
      opening,
      updateReviewGame,
      setMove,
      addMove,
      removeMove,
      saveReviewGame,
      discardGame,
      provider,
      addReviewGame,
      profile,
      saveProfile,
      backendOnline,
      checkBackend,
      pollReviewQueue,
      archive,
      loadArchive,
      activeEvent,
    ]
  )

  return <PigeonContext.Provider value={value}>{children}</PigeonContext.Provider>
}

export function usePigeon() {
  const ctx = useContext(PigeonContext)
  if (!ctx) throw new Error('usePigeon must be used within PigeonProvider')
  return ctx
}
