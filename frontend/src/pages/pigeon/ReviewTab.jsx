import { Fragment, useState } from 'react'
import MoveEditor from '../../components/MoveEditor'
import ScoresheetPhoto from '../../components/ScoresheetPhoto'
import { ON_PAGES } from '../../config'
import { usePigeon } from '../../context/PigeonContext'

const RESULTS = ['1-0', '0-1', '1/2-1/2', '*']
const MARKS = { problem: '?', fixed: '~', unsure: '~' }

function MoveCell({ move, open, onClick }) {
  if (!move) return <div />
  const unknown = !move.san || (move.status === 'problem' && !move.raw)
  return (
    <button type="button" className={`pigeon-movecell ${move.status}`} aria-expanded={open} onClick={onClick}>
      {unknown ? (move.missing ? 'missing' : 'unread') : move.san} {MARKS[move.status]}
    </button>
  )
}

function GameMoves({ game }) {
  const { setMove, addMove, removeMove } = usePigeon()
  const [open, setOpen] = useState(null)
  const [jumps, setJumps] = useState(0) // so that "Settle move" also scrolls back to an open editor
  const { moves, checking } = game
  const isMarked = (m) => m.status === 'fixed' || m.status === 'unsure'
  const problem = moves.findIndex((m) => m.status === 'problem')
  const next = problem >= 0 ? problem : moves.findIndex(isMarked)
  const toCompare = moves.filter(isMarked).length

  const cell = (ply) => (
    <MoveCell move={moves[ply]} open={open === ply} onClick={() => setOpen(open === ply ? null : ply)} />
  )
  const close = (action) => {
    setOpen(null)
    action()
  }

  return (
    <div className={game.photo ? 'pigeon-review-body' : ''}>
      <div className="pigeon-review-head">
        {game.photo && <ScoresheetPhoto src={game.photo} />}
        <div className="pigeon-check-summary" role="status">
          {checking && 'Checking the game again…'}
          {!checking && next >= 0 && (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setOpen(next)
                setJumps(jumps + 1)
              }}
            >
              {problem >= 0 ? 'Settle' : 'Compare'} move {Math.floor(next / 2) + 1}
            </button>
          )}
          {!checking && problem < 0 && <span>Every move is legal.</span>}
          {!checking && toCompare > 0 && (
            <span>
              {toCompare} {toCompare === 1 ? 'move' : 'moves'} marked ~ to compare with the photo.
            </span>
          )}
        </div>
      </div>
      <div>
        <div className="pigeon-movegrid">
          <div className="hd">#</div>
          <div className="hd">White</div>
          <div className="hd">Black</div>
          {Array.from({ length: Math.ceil(moves.length / 2) }, (_, row) => (
            <Fragment key={row}>
              <div>{row + 1}</div>
              {cell(row * 2)}
              {cell(row * 2 + 1)}
              {open !== null && Math.floor(open / 2) === row && (
                <MoveEditor
                  key={`${open}/${jumps}`}
                  moves={moves}
                  ply={open}
                  photo={game.photo}
                  onPick={(san) => close(() => setMove(game, open, san))}
                  onAdd={() => addMove(game, open)}
                  onRemove={() => close(() => removeMove(game, open))}
                />
              )}
            </Fragment>
          ))}
        </div>
        <button
          type="button"
          className="ghost"
          style={{ marginTop: 10 }}
          onClick={() => {
            addMove(game, moves.length)
            setOpen(moves.length)
          }}
        >
          Add a move at the end
        </button>
      </div>
    </div>
  )
}

export default function ReviewTab() {
  const { reviewGames, opening, updateReviewGame, saveReviewGame, discardGame, pollReviewQueue, backendOnline } =
    usePigeon()
  const [busy, setBusy] = useState(null)
  const syncs = backendOnline && !ON_PAGES

  if (!reviewGames.length) {
    return (
      <>
        {syncs && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 14,
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11,
              opacity: 0.75,
            }}
          >
            <span>Scans from other devices appear here automatically (checks every ~7s).</span>
            <button type="button" className="ghost" style={{ padding: '5px 10px', fontSize: 10 }} onClick={pollReviewQueue}>
              ↻ Check now
            </button>
          </div>
        )}
        <div className="pigeon-empty">
          {opening && backendOnline !== false
            ? 'Opening your games…'
            : 'No games queued for review. Scan photos or paste a PGN first.'}
        </div>
      </>
    )
  }

  return (
    <>
      {syncs && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 14,
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            opacity: 0.75,
          }}
        >
          <span>Scans from other devices appear here automatically (checks every ~7s).</span>
          <button type="button" className="ghost" style={{ padding: '5px 10px', fontSize: 10 }} onClick={pollReviewQueue}>
            ↻ Check now
          </button>
        </div>
      )}
      {reviewGames.map((g, gi) => {
        const open = g.moves.filter((m) => m.status === 'problem').length
        const label = `Game ${gi + 1} of ${reviewGames.length}${open ? ` · ${open} to settle` : ''}`

        return (
          <div key={g.id} className="pigeon-card" data-label={label}>
            {g.backendGameId && !ON_PAGES && (
              <span className="pigeon-tag" style={{ background: 'var(--board-green)', position: 'absolute', top: -10, right: 14 }}>
                synced
              </span>
            )}
            <div className="pigeon-field-row pair">
              <div>
                <label>Tournament</label>
                <input
                  type="text"
                  value={g.tournament}
                  onChange={(e) => updateReviewGame(g.id, { tournament: e.target.value })}
                />
              </div>
              <div>
                <label>Section</label>
                <input
                  type="text"
                  value={g.section || ''}
                  placeholder="Open, U1800, etc."
                  onChange={(e) => updateReviewGame(g.id, { section: e.target.value })}
                />
              </div>
            </div>
            <div className="pigeon-field-row pair">
              <div>
                <label>Round</label>
                <input type="text" value={g.round} onChange={(e) => updateReviewGame(g.id, { round: e.target.value })} />
              </div>
              <div>
                <label>Board</label>
                <input type="text" value={g.board || ''} onChange={(e) => updateReviewGame(g.id, { board: e.target.value })} />
              </div>
            </div>
            <div className="pigeon-field-row pair">
              <div>
                <label>White</label>
                <input type="text" value={g.white} onChange={(e) => updateReviewGame(g.id, { white: e.target.value })} />
              </div>
              <div>
                <label>Black</label>
                <input type="text" value={g.black} onChange={(e) => updateReviewGame(g.id, { black: e.target.value })} />
              </div>
            </div>
            <div className="pigeon-field-row pair">
              <div>
                <label>Date</label>
                <input type="date" value={g.date} onChange={(e) => updateReviewGame(g.id, { date: e.target.value })} />
              </div>
              <div>
                <label>Result</label>
                <select value={g.result} onChange={(e) => updateReviewGame(g.id, { result: e.target.value })}>
                  {RESULTS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <GameMoves game={g} />
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <button
                type="button"
                className="primary"
                disabled={busy === g.id || g.checking}
                onClick={async () => {
                  setBusy(g.id)
                  try {
                    await saveReviewGame(g)
                  } catch (err) {
                    alert(err.message)
                  } finally {
                    setBusy(null)
                  }
                }}
              >
                {busy === g.id ? 'Saving…' : 'Confirm & save to archive'}
              </button>
              <button type="button" className="ghost" onClick={() => discardGame(g.id)}>
                Discard
              </button>
            </div>
          </div>
        )
      })}
    </>
  )
}
