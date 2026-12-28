import { useEffect, useMemo, useState } from 'react'
import { api } from '../../api/client'
import Confirm from '../../components/Confirm'
import Empty from '../../components/Empty'
import GameList from '../../components/GameList'
import Icon from '../../components/Icon'
import OpeningGames from '../../components/OpeningGames'
import { ON_PAGES } from '../../config'
import { usePigeon } from '../../context/PigeonContext'
import { downloadText } from '../../utils/chessMoves'
import { describeGames, emptiedBy, NO_EVENT, plural } from '../../utils/games'
import ReplayPanel from './ReplayPanel'

const matches = (game, query) => [game.white, game.black, game.event, game.result].join(' ').toLowerCase().includes(query.trim().toLowerCase())

/** The names of the tournaments. Games without one come last. */
function tournamentsOf({ events }, games) {
  const names = [...new Set(events.map((e) => e.name))].sort((a, b) => a.localeCompare(b))
  return games.some((g) => g.event === NO_EVENT) ? [...names, NO_EVENT] : names
}

/** All tournaments, to choose one or to add one. */
function Tournaments({ games, names, chosen }) {
  const { setActiveEvent, loadArchive, showToast } = usePigeon()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const count = (event) => games.filter((g) => g.event === event).length

  async function create(e) {
    e.preventDefault()
    const title = name.trim()
    if (!title) return
    setCreating(true)
    try {
      await api.createEvent({ name: title })
      setName('')
      setAdding(false)
      await loadArchive()
      showToast(`Added ${title}`)
    } catch (err) {
      showToast(`Could not add the tournament: ${err.message}`)
    } finally {
      setCreating(false)
    }
  }

  return (
    <section className="panel tournaments">
      <div className="panel-head">
        <h2>Tournaments</h2>
      </div>
      <ul>
        {[null, ...names].map((event) => (
          <li key={event ?? ''}>
            <button type="button" aria-pressed={event === chosen} onClick={() => setActiveEvent(event)}>
              <span>{event ?? 'All games'}</span>
              <span className="dim">{event ? count(event) : games.length}</span>
            </button>
          </li>
        ))}
        <li>
          <button type="button" className="new-tournament" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            <Icon name="plus" size={16} /> New tournament
          </button>
        </li>
      </ul>
      {adding && (
        <form className="field-and-button" onSubmit={create}>
          <label className="field">
            <span>Name of the tournament</span>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nairobi County Open 2026" autoFocus />
          </label>
          <button type="submit" className="btn" disabled={creating || !name.trim()}>
            {creating ? 'Adding…' : 'Add'}
          </button>
        </form>
      )}
    </section>
  )
}

/** Asks before a saved game is deleted. */
function DeleteGame({ game, onClose }) {
  const { archive, deleteGame, showToast } = usePigeon()
  const [tournament] = emptiedBy(archive.games.find((g) => g.id === game.id), archive)
  const named = game.white !== '?' && game.black !== '?'
  const players = `${game.white} – ${game.black}`

  async function confirm() {
    onClose()
    try {
      await deleteGame(game.id)
      showToast(named ? `Deleted ${players}` : 'Deleted the game')
    } catch (err) {
      showToast(`Could not delete the game: ${err.message}`)
    }
  }

  return (
    <Confirm
      title={`Delete ${named ? players : 'this game'}?`}
      text={`You cannot get it back. If you may want it later, download the PGN first.${tournament ? ` ${tournament.name} has no other games, so it leaves the list too.` : ''}`}
      action="Delete"
      onConfirm={confirm}
      onClose={onClose}
    />
  )
}

export default function ArchiveTab() {
  const { archive, activeEvent, backendOnline, loadArchive, openTab, gameId, profile, reviewGames } = usePigeon()
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState(null)
  const games = useMemo(() => describeGames(archive), [archive])
  const replayed = games.find((g) => g.id === gameId)
  const missing = archive.loaded && gameId && !replayed
  useEffect(() => {
    if (missing) openTab('archive', { replace: true }) // it was deleted, here or somewhere else
  }, [missing, openTab])
  const title = (
    <h1 className="page-title">
      <Icon name="archive" size={30} /> Archive
    </h1>
  )

  if (backendOnline === false) {
    return (
      <>
        {title}
        <Empty title={ON_PAGES ? 'This browser does not store games' : 'The Pigeon server cannot be reached'}>
          {ON_PAGES
            ? 'Private browsing or blocked site data can cause this. Open Pigeon in a normal window, or allow site data for this page.'
            : 'Start the FastAPI server to see your saved games.'}
        </Empty>
      </>
    )
  }
  if (!archive.loaded) return <OpeningGames title={title} />

  const question = deleting && <DeleteGame game={deleting} onClose={() => setDeleting(null)} />
  if (replayed) {
    return (
      <>
        <ReplayPanel key={replayed.id} game={replayed} onClose={() => openTab('archive')} onDelete={() => setDeleting(replayed)} />
        {question}
      </>
    )
  }

  const names = tournamentsOf(archive, games)
  const chosen = names.includes(activeEvent) ? activeEvent : null // it may have left the list with its last game
  const shown = games.filter((g) => (!chosen || g.event === chosen) && matches(g, query))
  const waiting = reviewGames.length
  const those = shown.length < games.length ? `these ${shown.length}` : `all ${shown.length}`
  return (
    <>
      <div className="page-head">
        {title}
        <div className="page-actions">
          {!ON_PAGES && (
            <button type="button" className="text-btn" onClick={loadArchive}>
              <Icon name="turn" size={16} /> Load again
            </button>
          )}
          {shown.length > 0 && (
            <button type="button" className="btn" onClick={() => downloadText('pigeon-games.pgn', shown.map((g) => g.pgn).join('\n\n'))}>
              <Icon name="download" /> Download {shown.length > 1 && those}
            </button>
          )}
        </div>
      </div>
      {waiting > 0 && (
        <button type="button" className="panel waiting" onClick={() => openTab('review')}>
          <Icon name="review" size={22} />
          <span>{plural(waiting, 'game')} waiting in Review</span>
          <Icon name="right" size={16} />
        </button>
      )}
      <div className="columns archive">
        <div>
          {games.length > 0 && (
            <div className="field-with-icon">
              <Icon name="search" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Player, tournament or result" aria-label="Search the archive" />
            </div>
          )}
          {shown.length > 0 ? (
            <section className="panel">
              <GameList
                games={shown}
                me={profile.name}
                onOpen={(game) => openTab(`archive/${game.id}`)}
                onDownload={(game) => downloadText(`${game.white}_vs_${game.black}.pgn`, game.pgn)}
                onDelete={setDeleting}
              />
            </section>
          ) : games.length ? (
            <div className="panel panel-body soft">{query ? `No game matches “${query}”${chosen ? ` in ${chosen}` : ''}.` : 'No games in this tournament yet.'}</div>
          ) : (
            <Empty
              title="No saved games yet"
              actions={
                <button type="button" className="btn green wide" onClick={() => openTab('scan')}>
                  <Icon name="camera" size={24} /> Scan a scoresheet
                </button>
              }
            >
              Games come here once you have checked them and pressed “Save to archive”.
            </Empty>
          )}
        </div>
        <Tournaments games={games} names={names} chosen={chosen} />
      </div>
      {question}
    </>
  )
}
