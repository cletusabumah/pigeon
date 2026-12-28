import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { browserApi } from '../api/browserApi'
import { api } from '../api/client'
import { ON_PAGES, PROVIDER } from '../config'
import { reconstruct } from '../scan/inBackground'
import { prepareImage } from '../scan/prepareImage'
import { isWaiting, readAnyWayUp, readInTurn } from '../scan/queue'
import { readHere } from '../scan/readHere'
import { BLANK_SHEET, reviewToLocalGame } from '../utils/chessMoves'
import { describeGames, emptiedBy, NO_EVENT, plural } from '../utils/games'
import { newId, serverIdOf } from '../utils/ids'
import { onOtherTabs } from '../utils/otherTabs'
import { contentOf, discardGame as discard, hasArrived, isFromHere, learn, saveGame, versionOf } from '../utils/saveGame'

const PROFILE_KEY = 'pigeon_profile'
/** Where games are. On GitHub Pages, there is only this browser. */
const STORES = { browser: browserApi, server: ON_PAGES ? null : api }

const defaultProfile = {
  name: '',
  fide_id: '',
  fide_rating: '',
  chesscom: '',
  chesscom_rating: '',
  lichess: '',
  lichess_rating: '',
}

/** Whether this browser lets Pigeon store games. Without that, unfinished ones last until the page is closed. */
const canStore = () => browserApi.health().then(() => true, () => false)
const isOpen = (move) => move.status === 'problem' || move.status === 'pending'
const SCREENS = ['home', 'scan', 'paste', 'review', 'archive', 'profile']
const SHOWS_ARCHIVE = ['home', 'archive', 'profile']
const NOT_LOADED = { events: [], games: [], players: {}, loaded: false, error: null }
const IN_ARCHIVE = 'This game is in your archive already.'
const NOTHING = { versions: [], sent: [] }

/** All that the archive shows. */
async function readArchive(again = true) {
  const [events, games, players] = await Promise.all([api.listEvents(), api.listGames(), api.listPlayers()])
  const known = new Set([...events, ...players].map((entry) => entry.id))
  // A game that was saved between these questions would show without its names.
  const incomplete = games.some((g) => [g.event_id, g.white_player_id, g.black_player_id].some((id) => id && !known.has(id)))
  if (incomplete && again) return readArchive(false)
  return { events, games, players: Object.fromEntries(players.map((player) => [player.id, player])) }
}

/** Does something one at a time. If it is asked for once more meanwhile, it follows, because it may have looked too early. */
function inTurn() {
  let running, next, latest
  const run = () => {
    next = null
    running = latest().finally(() => (running = null))
    return running
  }
  return (work) => {
    latest = work
    if (!running && !next) return run()
    next ??= running.then(run)
    return next
  }
}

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
  const known = useRef(new Map()) // what this tab knows of each game in Review, see saveGame.js
  const [lookHere] = useState(inTurn) // for what has changed in this browser,
  const [lookThere] = useState(inTurn) // and on the server, which may take a while
  // For work that takes a while, during which these change
  const photosNow = useRef(pendingImages)
  const changePhotos = useCallback((change) => {
    photosNow.current = change(photosNow.current)
    setPendingImages(photosNow.current)
  }, [])
  const gamesNow = useRef(reviewGames)
  const changeGames = useCallback((change) => {
    gamesNow.current = change(gamesNow.current)
    setReviewGames(gamesNow.current)
  }, [])
  const tabNow = useRef(tab)
  useEffect(() => {
    tabNow.current = tab
  }, [tab])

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

  const updateReviewGame = useCallback((id, patch) => {
    changeGames((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)))
  }, [changeGames])
  const addToReview = useCallback((game, seen = NOTHING) => {
    const shown = gamesNow.current.find((g) => g.id === game.id)
    if (shown) return shown // it may be corrected already
    known.current.set(game.id, seen)
    changeGames((prev) => [...prev, game])
    return game
  }, [changeGames])

  /**
   * Puts a game in the review queue, with every move checked against the others. `store` is where
   * it is: on the server, or in this browser (see browserApi.js).
   */
  const openForReview = useCallback(async (gameId, store = api) => {
    seenGames.current.add(gameId)
    try {
      let review = await store.getReview(gameId)
      if (review.status === 'verified') throw new Error(IN_ARCHIVE)
      const remote = review.remote ?? store !== browserApi // it was read on the server
      if (store !== browserApi) {
        // From now on, this browser keeps the corrections, if it can.
        const copy = { id: gameId, draft: reviewToLocalGame(review), remote, photo_url: review.scoresheet_url }
        review = await browserApi.createGame(copy).then(() => browserApi.getReview(gameId), () => review)
      }
      const game = { ...reviewToLocalGame(review), draftId: review.draft ? gameId : null, remote, photoFile: review.file }
      game.moves = await reconstruct(game.moves)
      if (game.serverId) seenGames.current.add(game.serverId)
      return addToReview(game, review.draft && learn(NOTHING, review))
    } catch (err) {
      seenGames.current.delete(gameId)
      throw err
    }
  }, [addToReview])

  /** Opens a game that was just stored here. If that fails, people try again, so it does not stay behind. */
  const openNewGame = useCallback(
    async (id) => {
      try {
        return await openForReview(id, browserApi)
      } catch (err) {
        await browserApi.deleteGame(id).catch(() => {})
        throw err
      }
    },
    [openForReview]
  )

  /** Checks the whole game again after a change: one answer often settles other moves too. */
  const checkMoves = useCallback(
    async (id, moves, { quietly = false } = {}) => {
      const check = {}
      latestCheck.current.set(id, check)
      const finish = (result) => latestCheck.current.get(id) === check && updateReviewGame(id, { ...result, checking: false })
      updateReviewGame(id, { checking: !quietly })
      try {
        finish({ moves: await reconstruct(moves) })
      } catch (err) {
        finish()
        showToast(err.message)
      }
    },
    [showToast, updateReviewGame]
  )

  /**
   * Brings Review in line with a store. New games are opened. A game that is not waiting there any
   * more was saved or discarded in another tab or on another device, and leaves Review here too.
   */
  const follow = useCallback(
    async (store) => {
      const here = store === browserApi
      const shown = new Map(gamesNow.current.filter((g) => (here ? g.draftId : g.remote)).map((g) => [g.id, known.current.get(g.id)]))
      const waiting = new Map((await store.listGames({ game_status: 'needs_review' })).map((g) => [g.id, g]))

      let gone = 0
      for (const game of gamesNow.current.filter((g) => shown.has(g.id) && !waiting.has(g.id) && !g.busy)) {
        const seen = known.current.get(game.id)
        if (!here) {
          // The archive has an earlier version from here. The corrections since then still have to be saved.
          if (await isFromHere(game, seen, STORES)) continue
          // Another tab knows more about it, and this one will hear of that.
          if (game.draftId && !(await browserApi.deleteGame(game.draftId, seen))) continue
        }
        seenGames.current.delete(game.id)
        changeGames((prev) => prev.filter((g) => g.busy || g.id !== game.id))
        gone += 1
      }

      // What other tabs have done with the games that are shown here.
      for (const game of here ? waiting.values() : []) {
        const seen = shown.get(game.id)
        if (!seen || known.current.get(game.id) !== seen) continue // or it was corrected here in the meantime
        const now = learn(seen, game)
        known.current.set(game.id, now)
        if (now.draft === seen.draft) continue
        const { moves, ...sheet } = now.draft
        const sameMoves = versionOf({ moves }) === versionOf({ moves: seen.draft.moves })
        // Right away, so that nobody saves what was there until now.
        flushSync(() => {
          updateReviewGame(game.id, sameMoves ? sheet : now.draft)
          if (!sameMoves) checkMoves(game.id, moves)
        })
      }

      const unseen = [...waiting.keys()].filter((id) => !seenGames.current.has(id))
      const opened = await Promise.allSettled(unseen.map((id) => openForReview(id, store)))
      return { gone, added: opened.filter((o) => o.status === 'fulfilled').length }
    },
    [changeGames, checkMoves, openForReview, updateReviewGame]
  )

  /** A game stays in Review if nobody knows whether saving it worked. This finds out, as soon as the server answers again. */
  const settleSent = useCallback(async () => {
    let arrived = 0
    for (const game of gamesNow.current.filter((g) => !g.busy && known.current.get(g.id).sent.length)) {
      const seen = known.current.get(game.id)
      if (!(await hasArrived(game, STORES)) || known.current.get(game.id) !== seen) continue // or it was corrected meanwhile
      changeGames((prev) => prev.filter((g) => g.id !== game.id))
      if (game.draftId) await browserApi.deleteGame(game.draftId, seen)
      seenGames.current.delete(game.id) // it comes back if another tab has corrected it
      arrived += 1
    }
    return arrived
  }, [changeGames])

  const pollReviewQueue = useCallback(async () => {
    const nothing = { gone: 0, added: 0 }
    const sayGone = (count, where) => {
      if (count) showToast(`${count === 1 ? 'A game was' : `${count} games were`} saved or discarded ${where}.`)
    }
    // This browser's games come first, because they know which ones on the server belong to them.
    await lookHere(async () => {
      const { gone } = await follow(browserApi).catch(() => nothing)
      sayGone(gone, 'in another tab')
    })
    if (ON_PAGES || !backendOnline) return
    await lookThere(async () => {
      const arrived = await settleSent().catch(() => 0)
      const { gone, added } = await follow(api).catch(() => nothing)
      if (arrived) showToast(`${arrived === 1 ? 'The game is' : `${arrived} games are`} in your archive now.`)
      else if (added) showToast(`${plural(added, 'more game')} to review`)
      else sayGone(gone, 'on another device')
    })
  }, [backendOnline, follow, lookHere, lookThere, settleSent, showToast])

  // Also when the app opens, so that the tab shows how many games are waiting.
  useEffect(() => {
    pollReviewQueue().then(() => backendOnline !== null && setOpening(false))
    if (tab !== 'review') return undefined
    const id = setInterval(() => document.hidden || pollReviewQueue(), 7000)
    return () => clearInterval(id)
  }, [tab, backendOnline, pollReviewQueue])

  const loadArchive = useCallback(async () => {
    const load = {}
    latestLoad.current = load
    setArchive((prev) => (prev.error ? NOT_LOADED : prev))
    try {
      const lists = await readArchive()
      if (latestLoad.current !== load) return
      const loaded = { ...lists, loaded: true, error: null }
      setArchive(loaded)
      // A tournament that is gone cannot stay chosen.
      const names = [...lists.events.map((e) => e.name), ...describeGames(lists).map((g) => g.event)]
      setActiveEvent((chosen) => (names.includes(chosen) ? chosen : null))
    } catch (err) {
      if (latestLoad.current !== load) return
      setArchive((prev) => (prev.loaded ? prev : { ...NOT_LOADED, error: err.message }))
      showToast(`Could not load your games: ${err.message}`)
    }
  }, [showToast])

  useEffect(() => {
    if (SHOWS_ARCHIVE.includes(tab) && backendOnline) loadArchive()
  }, [tab, backendOnline, loadArchive])

  // Another tab has changed something, or somebody comes back to this one.
  useEffect(() => {
    let soon
    const catchUp = () => {
      clearTimeout(soon)
      if (document.hidden) return
      if (backendOnline === false) checkBackend()
      pollReviewQueue()
      if (backendOnline && SHOWS_ARCHIVE.includes(tab)) loadArchive()
    }
    const stopListening = onOtherTabs(() => {
      clearTimeout(soon)
      soon = setTimeout(catchUp, 200) // changes often come in groups
    })
    document.addEventListener('visibilitychange', catchUp)
    return () => {
      clearTimeout(soon)
      stopListening()
      document.removeEventListener('visibilitychange', catchUp)
    }
  }, [backendOnline, checkBackend, loadArchive, pollReviewQueue, tab])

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
      const lostScans = [...(item.lostScans ?? []), item.scanId].filter(Boolean) // nobody knows whether they worked
      patchPending(item.id, { turns: turned.turns, status: 'pending', errorMsg: null, scanId: undefined, lostScans })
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

  /**
   * If the server is needed and cannot be reached, the game stays in Review with every correction.
   * `busy` is noted on the game, because somebody may leave Review and come back before this is done.
   */
  const discardGame = useCallback(
    async (id) => {
      const game = gamesNow.current.find((g) => g.id === id)
      if (!game || game.busy) return // saved in the meantime, or about to be
      updateReviewGame(id, { busy: 'discarding' })
      try {
        const saved = await discard({ ...game, known: known.current.get(id) }, STORES)
        changeGames((prev) => prev.filter((g) => g.id !== id))
        if (saved) showToast('This game is already in your archive. You can delete it there.')
      } catch (err) {
        updateReviewGame(id, { busy: null })
        showToast(`Could not discard the game: ${err.message}`)
      }
    },
    [changeGames, showToast, updateReviewGame]
  )

  /** Discards what the server has read from a photo, if it has: no answer came. */
  const discardScan = useCallback(
    async (scanId) => {
      const id = await api.gameOfScan(scanId)
      if (!id) return
      if (gamesNow.current.some((g) => g.id === id)) discardGame(id)
      else {
        seenGames.current.add(id)
        api.discardGame(id).catch(() => seenGames.current.delete(id)) // then it shows in Review
      }
    },
    [discardGame]
  )

  const readsHere = ON_PAGES || provider === 'pigeon' // and not on the server
  /** Reads one photo and puts the game in the review queue. */
  const scan = useCallback(
    async (photo, { scanId, onProgress }) => {
      if (!readsHere) return openForReview(await api.readPhoto(photo, { scanId }))
      // The server gets the photo and the game on saving. Until then, this browser keeps them.
      if (ON_PAGES || (await canStore())) return openNewGame(await browserApi.readPhoto(photo, { onProgress }))
      const moves = await reconstruct(await readHere(photo, { onProgress }))
      return addToReview({ ...BLANK_SHEET, id: newId(), moves, photo: URL.createObjectURL(photo), photoFile: photo })
    },
    [addToReview, readsHere, openForReview, openNewGame]
  )

  /** Goes to Review, unless somebody has left the screen where this began. They may be typing somewhere else. */
  const showReview = useCallback(
    (from, news) => (tabNow.current === from ? openTab('review') : showToast(news)),
    [openTab, showToast]
  )

  const processPendingImages = useCallback(async () => {
    // If the answer of the server gets lost, the next try uses the same id, and finds the game that was read.
    const read = async ({ id, file, turns, gameId, lostScans = [], scanId = serverIdOf(newId()) }) => {
      patchPending(id, { status: 'processing', errorMsg: null, errorCode: null, rows: 0, scanId })
      try {
        const { game, turns: upright } = await readAnyWayUp(turns, async (tried) => {
          const { photo } = await prepareImage(file, tried)
          return scan(photo, { scanId, onProgress: (rows) => patchPending(id, { rows }) })
        })
        // Read before, and then turned: this result takes the place of the earlier ones.
        if (gameId && gameId !== game.id) discardGame(gameId)
        if (!readsHere) lostScans.forEach(discardScan)
        const status = game.moves.some(isOpen) ? 'flagged' : 'ok'
        patchPending(id, { status, turns: upright, gameId: game.id, scanId: undefined, lostScans: undefined })
        return true
      } catch (err) {
        patchPending(id, { status: 'failed', errorMsg: err.message, errorCode: err.code })
        return false
      }
    }
    const ids = pendingImages.filter(isWaiting).map((p) => p.id)
    const count = await readInTurn(ids, (id) => photosNow.current.find((p) => p.id === id), read)
    if (count) showReview('scan', `${plural(count, 'photo')} read. You can check ${count === 1 ? 'the game' : 'the games'} in Review.`)
  }, [pendingImages, patchPending, readsHere, scan, discardGame, discardScan, showReview])

  /** Somebody corrects a game. That survives a reload, and shows in Pigeon's other tabs. */
  const correctGame = useCallback(
    (game, changes) => {
      updateReviewGame(game.id, changes)
      if (!game.draftId) return
      const before = known.current.get(game.id)
      const draft = { ...before.draft, ...changes, version: newId() }
      known.current.set(game.id, learn(before, { draft }))
      browserApi.saveDraft(game.draftId, draft, before).catch((err) => {
        showToast(err.message)
        pollReviewQueue() // maybe another tab has changed it
      })
    },
    [pollReviewQueue, showToast, updateReviewGame]
  )
  const changeMoves = useCallback(
    (game, moves, options) => {
      correctGame(game, { moves })
      return checkMoves(game.id, moves, options)
    },
    [checkMoves, correctGame]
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
      const before = known.current.get(g.id)
      const now = { ...before, sent: [...before.sent, contentOf(g)] }
      known.current.set(g.id, now)
      updateReviewGame(g.id, { busy: 'saving' })
      try {
        await saveGame({ ...g, known: now }, STORES)
      } catch (err) {
        updateReviewGame(g.id, { busy: null })
        showToast(err.message)
        pollReviewQueue() // maybe another tab or device was faster
        return
      }
      changeGames((prev) => prev.filter((other) => other.id !== g.id))
      seenGames.current.delete(g.id) // it only comes back if another tab has corrected it in the meantime
      setArchive(NOT_LOADED)
      loadArchive() // the archive may be open already
      const corrected = g.moves.filter((m) => m.corrected).length
      const work = g.photo ? ` You corrected ${corrected} of ${g.moves.length} moves.` : ''
      showToast(`Saved to ${g.tournament?.trim() || NO_EVENT}.${work}`)
    },
    [changeGames, loadArchive, pollReviewQueue, showToast, updateReviewGame]
  )

  const addReviewGame = useCallback(
    async (game) => {
      if (await canStore()) await openNewGame((await browserApi.createGame({ draft: game })).id)
      else addToReview({ id: newId(), ...game })
      showReview('paste', 'You can check the game in Review.')
    },
    [addToReview, openNewGame, showReview]
  )

  const saveProfile = useCallback(
    (next) => {
      setProfile(next)
      try {
        localStorage.setItem(PROFILE_KEY, JSON.stringify(next))
        showToast('Profile saved')
      } catch {
        showToast('This browser does not let Pigeon store your profile. It is gone when you close the page.')
      }
    },
    [showToast]
  )
  // Another tab has changed the profile.
  useEffect(() => {
    const onStorage = ({ key }) => key === PROFILE_KEY && setProfile(loadProfile())
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useEffect(() => {
    browserApi.removeStrayPhotos().catch(() => {}) // only to tidy up
  }, [])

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
      correctGame,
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
      correctGame,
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
