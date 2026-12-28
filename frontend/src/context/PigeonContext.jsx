import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { browserApi } from '../api/browserApi'
import { api } from '../api/client'
import { ON_PAGES, PROVIDER } from '../config'
import { reconstruct } from '../scan/inBackground'
import { prepareImage } from '../scan/prepareImage'
import { isWaiting, readAnyWayUp, readInTurn } from '../scan/queue'
import { readHere } from '../scan/readHere'
import { BLANK_SHEET, reviewToLocalGame } from '../utils/chessMoves'
import { describeGames, emptiedBy } from '../utils/games'
import { saveGame } from '../utils/saveGame'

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
/** Whether this browser lets Pigeon store games. Without that, unfinished ones last until the page is closed. */
const canStore = () => browserApi.health().then(() => true, () => false)
const isOpen = (move) => move.status === 'problem' || move.status === 'pending'
const SCREENS = ['home', 'scan', 'paste', 'review', 'archive', 'profile']
const NOT_LOADED = { events: [], games: [], players: {}, loaded: false, error: null }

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
  // Every screen has its own address, so that going back works as people expect.
  const [, screen, gameId] = useLocation().pathname.split('/')
  const tab = SCREENS.includes(screen) ? screen : 'home'
  const navigate = useNavigate()
  const openTab = useCallback((id, options) => navigate(id === 'home' ? '/' : `/${id}`, options), [navigate])
  const [toast, setToast] = useState(null)
  const hideToast = useRef(null)
  const [provider, setProvider] = useState(PROVIDER) // how photos are read
  const [pendingImages, setPendingImages] = useState([])
  const [reviewGames, setReviewGames] = useState([])
  const [opening, setOpening] = useState(true) // until the games left from last time are here
  const [profile, setProfile] = useState(loadProfile)
  const [backendOnline, setBackendOnline] = useState(null)
  const [archive, setArchive] = useState(NOT_LOADED)
  const [activeEvent, setActiveEvent] = useState(null)
  const latestLoad = useRef(null) // an earlier answer does not know what was saved or deleted since
  const seenGames = useRef(new Set()) // opened, saved or discarded here, so not to be synced again
  const latestCheck = useRef(new Map()) // the most recent check of each game wins
  const savedDrafts = useRef(new Map())
  const polling = useRef(null) // the check for new scans that is running, if any
  const photosNow = useRef(pendingImages) // for work that takes a while, during which these change
  const changePhotos = useCallback((change) => {
    photosNow.current = change(photosNow.current)
    setPendingImages(photosNow.current)
  }, [])
  const gamesNow = useRef(reviewGames)
  useEffect(() => {
    gamesNow.current = reviewGames
  }, [reviewGames])

  const showToast = useCallback((msg) => {
    setToast(msg)
    clearTimeout(hideToast.current)
    hideToast.current = setTimeout(() => setToast(null), 5000)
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

  /**
   * Puts a game in the review queue, with every move checked against the others. `store` is where
   * it is: on the server, or in this browser (see browserApi.js).
   */
  const openForReview = useCallback(async (gameId, store = api) => {
    seenGames.current.add(gameId)
    try {
      const review = await store.getReview(gameId)
      const game = reviewToLocalGame(review)
      if (store === browserApi) game.draftId = gameId
      if (store !== api) {
        // Not on the server yet, or only in part if saving was interrupted.
        game.backendGameId = review.draft.serverId ?? null
        game.photoFile = review.draft.photoSent ? null : review.file
        if (game.backendGameId) seenGames.current.add(game.backendGameId)
      }
      game.moves = await reconstruct(game.moves)
      setReviewGames((prev) => (prev.some((g) => g.id === game.id) ? prev : [...prev, game]))
      return game
    } catch (err) {
      seenGames.current.delete(gameId)
      throw err
    }
  }, [])

  const pollReviewQueue = useCallback(() => {
    const openFrom = async (store) => {
      try {
        const pending = await store.listGames({ game_status: 'needs_review' })
        const opened = await Promise.allSettled(pending.filter((g) => !seenGames.current.has(g.id)).map((g) => openForReview(g.id, store)))
        return opened.filter((o) => o.status === 'fulfilled').length
      } catch {
        return 0
      }
    }
    const poll = async () => {
      // This browser's games come first, because they know which ones on the server belong to them.
      await openFrom(browserApi)
      const added = ON_PAGES || !backendOnline ? 0 : await openFrom(api)
      if (added) showToast(`${added} more ${added === 1 ? 'game' : 'games'} to review`)
    }
    // One at a time. A check that began while the backend was offline did not look there.
    const running = polling.current
    if (running?.online === backendOnline) return running.done
    const current = { online: backendOnline }
    polling.current = current
    current.done = Promise.resolve(running?.done).then(poll).then(() => {
      if (polling.current === current) polling.current = null
    })
    return current.done
  }, [backendOnline, openForReview, showToast])

  // Also when the app opens, so that the tab shows how many games are waiting.
  useEffect(() => {
    if (backendOnline === null) return undefined
    pollReviewQueue().then(() => setOpening(false))
    if (tab !== 'review') return undefined
    const id = setInterval(pollReviewQueue, 7000)
    return () => clearInterval(id)
  }, [tab, backendOnline, pollReviewQueue])

  const loadArchive = useCallback(async () => {
    const load = {}
    latestLoad.current = load
    setArchive((prev) => (prev.error ? NOT_LOADED : prev))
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
      if (latestLoad.current !== load) return
      const loaded = { events, games, players: playerMap, loaded: true, error: null }
      setArchive(loaded)
      // A tournament that is gone cannot stay chosen.
      const names = [...events.map((e) => e.name), ...describeGames(loaded).map((g) => g.event)]
      setActiveEvent((chosen) => (names.includes(chosen) ? chosen : null))
    } catch (err) {
      if (latestLoad.current !== load) return
      setArchive((prev) => (prev.loaded ? prev : { ...NOT_LOADED, error: err.message }))
      showToast(`Could not load your games: ${err.message}`)
    }
  }, [showToast])

  useEffect(() => {
    if (['home', 'archive', 'profile'].includes(tab) && backendOnline) {
      loadArchive()
    }
  }, [tab, backendOnline, loadArchive])

  /** Deletes a saved game for good. Its tournament goes with it if no other game is in there. */
  const deleteGame = useCallback(
    async (id) => {
      await api.deleteGame(id)
      setArchive((prev) => {
        const emptied = emptiedBy(prev.games.find((g) => g.id === id), prev)
        return { ...prev, games: prev.games.filter((g) => g.id !== id), events: prev.events.filter((e) => !emptied.includes(e)) }
      })
      loadArchive()
    },
    [loadArchive]
  )

  const patchPending = useCallback((id, patch) => {
    changePhotos((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)))
  }, [changePhotos])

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
      changePhotos((prev) => [...prev, ...items])
      items.forEach(inspect)
    },
    [changePhotos, inspect]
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
    changePhotos((prev) => prev.filter((p) => p.id !== item.id))
  }, [changePhotos])

  const clearPending = useCallback(() => {
    pendingImages.forEach((p) => URL.revokeObjectURL(p.dataUrl))
    changePhotos(() => [])
  }, [changePhotos, pendingImages])

  const updateReviewGame = useCallback((id, patch) => {
    setReviewGames((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)))
  }, [])

  /**
   * The server comes first: if it cannot be reached, the game stays in Review with every correction.
   * `busy` is noted on the game, because somebody may leave Review and come back before this is done.
   */
  const discardGame = useCallback(
    async (id) => {
      const game = gamesNow.current.find((g) => g.id === id)
      if (!game || game.busy) return // saved in the meantime, or about to be
      updateReviewGame(id, { busy: 'discarding' })
      try {
        const savedThere = game.backendGameId && !ON_PAGES && (await api.discardGame(game.backendGameId))
        const savedHere = game.draftId && (await browserApi.discardGame(game.draftId))
        setReviewGames((prev) => prev.filter((g) => g.id !== id))
        if (savedThere || savedHere) showToast('This game is already in your archive. You can delete it there.')
      } catch (err) {
        updateReviewGame(id, { busy: null })
        showToast(`Could not discard the game: ${err.message}`)
      }
    },
    [showToast, updateReviewGame]
  )

  /** Reads one photo and puts the game in the review queue. */
  const scan = useCallback(
    async (photo, onProgress) => {
      if (provider === 'pigeon' && !ON_PAGES) {
        // The server gets the photo and the game on saving. Until then, this browser keeps them.
        if (await canStore()) {
          const { id } = await browserApi.upload(photo)
          return openForReview((await browserApi.processUpload(id, { onProgress })).game_id, browserApi)
        }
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
    const read = async ({ id, file, turns, gameId }) => {
      patchPending(id, { status: 'processing', errorMsg: null, errorCode: null, rows: 0 })
      try {
        const { game, turns: upright } = await readAnyWayUp(turns, async (tried) => {
          const { photo } = await prepareImage(file, tried)
          return scan(photo, (rows) => patchPending(id, { rows }))
        })
        // Read before, and then turned: this result takes the place of the earlier one.
        if (gameId) discardGame(gameId)
        patchPending(id, { status: game.moves.some(isOpen) ? 'flagged' : 'ok', turns: upright, gameId: game.id })
        return true
      } catch (err) {
        patchPending(id, { status: 'failed', errorMsg: err.message, errorCode: err.code })
        return false
      }
    }
    const ids = pendingImages.filter(isWaiting).map((p) => p.id)
    if (await readInTurn(ids, (id) => photosNow.current.find((p) => p.id === id), read)) openTab('review')
  }, [pendingImages, patchPending, scan, discardGame, openTab])

  // Corrections to the games in this browser survive a reload.
  useEffect(() => {
    for (const game of reviewGames) {
      if (!game.draftId || savedDrafts.current.get(game.id) === game) continue
      savedDrafts.current.set(game.id, game)
      const { tournament, section, round, board, date, white, black, result, moves } = game
      const progress = ON_PAGES ? {} : { serverId: game.backendGameId, photoSent: !game.photoFile }
      const draft = { tournament, section, round, board, date, white, black, result, moves, ...progress }
      browserApi.saveDraft(game.draftId, draft).catch((err) => showToast(err.message))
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
      updateReviewGame(g.id, { busy: 'saving' })
      try {
        await saveGame(g, api, (done) => {
          if (done.backendGameId) seenGames.current.add(done.backendGameId)
          updateReviewGame(g.id, done)
        })
        if (g.draftId && !ON_PAGES) await browserApi.deleteGame(g.draftId)
      } catch (err) {
        updateReviewGame(g.id, { busy: null })
        showToast(err.message)
        return
      }
      setReviewGames((prev) => prev.filter((other) => other.id !== g.id))
      setArchive(NOT_LOADED)
      loadArchive() // the archive may be open already
      const corrected = g.moves.filter((m) => m.corrected).length
      const work = g.photo ? ` You corrected ${corrected} of ${g.moves.length} moves.` : ''
      showToast(`Saved to ${g.tournament || 'Unsorted'}.${work}`)
    },
    [loadArchive, showToast, updateReviewGame]
  )

  const addReviewGame = useCallback(
    async (game) => {
      if (await canStore()) await openForReview((await browserApi.createGame({ draft: game })).id, browserApi)
      else setReviewGames((prev) => [...prev, { id: newId(), ...game }])
      openTab('review')
    },
    [openForReview, openTab]
  )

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
      gameId,
      openTab,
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
      deleteGame,
      activeEvent,
      setActiveEvent,
    }),
    [
      tab,
      gameId,
      openTab,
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
      deleteGame,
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
