import { Fragment, useMemo, useRef, useState } from 'react'
import ChessBoard from '../../components/ChessBoard'
import Confirm from '../../components/Confirm'
import Icon from '../../components/Icon'
import MoveEditor from '../../components/MoveEditor'
import ScoresheetPhoto from '../../components/ScoresheetPhoto'
import Tabs from '../../components/Tabs'
import { usePigeon } from '../../context/PigeonContext'
import { plural } from '../../utils/games'
import { playThrough } from '../../utils/position'
import { useArrowKeys } from '../../utils/useArrowKeys'

const RESULTS = [
  ['1-0', '1-0 White won'],
  ['0-1', '0-1 Black won'],
  ['1/2-1/2', '½-½ Draw'],
  ['*', 'Not known'],
]
const isMarked = (m) => m.status === 'fixed' || m.status === 'unsure'
const moveNumber = (ply) => Math.floor(ply / 2) + 1

/** The sign behind a move: [icon, words for people who cannot see it]. */
function signFor(move) {
  if (move.status === 'problem') return ['alert', 'to settle']
  if (isMarked(move)) return ['eye', 'to compare with the photo']
  return move.locked ? ['check', 'confirmed'] : null
}

function Move({ move, open, odd, onClick }) {
  if (!move) return <div className={odd} />
  const unknown = !move.san || (move.status === 'problem' && !move.raw)
  const sign = signFor(move)
  return (
    <button type="button" className={`move ${move.status} ${odd}`} aria-expanded={open} onClick={onClick}>
      <span>
        {unknown ? (move.missing ? 'missing' : 'unread') : move.san}
        {sign && (
          <>
            <Icon name={sign[0]} size={16} />
            <span className="sr-only">{sign[1]}</span>
          </>
        )}
      </span>
    </button>
  )
}

/** What is left to do in this game, and a button to the next move that needs a look. */
function Checks({ moves, checking, onGo }) {
  const open = moves.filter((m) => m.status === 'problem').length
  const marked = moves.filter(isMarked).length
  const next = moves.findIndex((m) => (open ? m.status === 'problem' : isMarked(m)))
  const [icon, kind, text] = open
    ? ['alert', 'bad', `${plural(open, 'move')} to settle`]
    : marked
      ? ['eye', 'warn', `${plural(marked, 'move')} to compare`]
      : ['check', 'good', 'Every move is legal']
  return (
    <div className={`checks ${checking ? '' : kind}`} role="status">
      {checking ? <span className="spinner" /> : <Icon name={icon} size={22} />}
      <strong>{checking ? 'Checking the game again…' : text}</strong>
      {!checking && next >= 0 && (
        <button type="button" className="btn" onClick={() => onGo(next)}>
          Go to move {moveNumber(next)}
        </button>
      )}
    </div>
  )
}

function Details({ game }) {
  const { updateReviewGame } = usePigeon()
  const field = (key, label, options) => (
    <label className="field">
      <span>{label}</span>
      <input type="text" maxLength={255} value={game[key] || ''} onChange={(e) => updateReviewGame(game.id, { [key]: e.target.value })} {...options} />
    </label>
  )
  return (
    <div className="panel-body details" inert={Boolean(game.busy)}>
      {field('white', 'White')}
      {field('black', 'Black')}
      <label className="field">
        <span>Result</span>
        <select value={game.result} onChange={(e) => updateReviewGame(game.id, { result: e.target.value })}>
          {RESULTS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {field('date', 'Date', { type: 'date', max: '9999-12-31' })}
      {field('tournament', 'Tournament')}
      {field('section', 'Section', { placeholder: 'Open, U1800…', maxLength: 100 })}
      {field('round', 'Round', { inputMode: 'numeric', maxLength: 5 })}
      {field('board', 'Board', { inputMode: 'numeric', maxLength: 5 })}
    </div>
  )
}

export default function ReviewGame({ game }) {
  const { setMove, addMove, removeMove, saveReviewGame, discardGame } = usePigeon()
  const [part, setPart] = useState('moves')
  const [view, setView] = useState(game.photo ? 'photo' : 'board')
  const [chosen, setOpen] = useState(null) // the move whose editor is open
  const [jumps, setJumps] = useState(0) // so that "Go to move" also scrolls back to an open editor
  const [asking, setAsking] = useState(false)
  const head = useRef(null)
  const panel = useRef(null)
  const { moves, checking, busy } = game // while it is busy, nothing can be changed that would then be lost
  const open = moves[chosen] ? chosen : null // another tab may have removed it

  const steps = useMemo(() => playThrough(moves.map((m) => m.san)), [moves])
  const at = open === null ? steps.length - 1 : Math.min(open + 1, steps.length - 1)

  const show = (next) => {
    // Someone far down in the moves would otherwise arrive in the middle of the form.
    const hidden = head.current.getBoundingClientRect().bottom - panel.current.getBoundingClientRect().top
    if (hidden > 0) window.scrollBy(0, -hidden)
    setPart(next)
  }
  const go = (ply) => {
    setPart('moves')
    setOpen(ply)
    setJumps(jumps + 1)
  }
  const close = (action) => {
    setOpen(null)
    action()
  }
  useArrowKeys((by) => {
    const ply = open === null ? 0 : open + by
    if (busy || part !== 'moves' || !Number.isFinite(by) || !moves[ply]) return false
    setOpen(ply)
    return true
  })

  return (
    <div className="review">
      <div className="review-head" ref={head}>
        <div className="viewer">
          {game.photo && (
            <div className="switch" role="group" aria-label="Show">
              <button type="button" aria-pressed={view === 'photo'} onClick={() => setView('photo')}>
                <Icon name="sheet" size={18} /> <span>Photo</span>
              </button>
              <button type="button" aria-pressed={view === 'board'} onClick={() => setView('board')}>
                <Icon name="board" size={18} /> <span>Board</span>
              </button>
            </div>
          )}
          {view === 'photo' ? (
            <ScoresheetPhoto src={game.photo} box={moves[open]?.box} />
          ) : (
            <ChessBoard fen={steps[at].fen} move={steps[at]} label={at ? `The position after move ${moveNumber(at - 1)}` : 'The starting position'} />
          )}
        </div>
        <Checks moves={moves} checking={checking} onGo={go} />
      </div>

      <section className="panel review-panel" ref={panel}>
        <Tabs
          label="This game"
          tabs={[
            ['moves', 'Moves'],
            ['details', 'Names and event', !game.white && !game.black && <span key="dot" className="dot" title="No names yet" />],
          ]}
          current={part}
          onChange={show}
        />
        {part === 'details' ? (
          <Details game={game} />
        ) : (
          <div className="moves review-moves" inert={Boolean(busy)}>
            {Array.from({ length: Math.ceil(moves.length / 2) }, (_, row) => {
              const odd = row % 2 ? 'odd' : ''
              const cell = (ply) => <Move move={moves[ply]} odd={odd} open={open === ply} onClick={() => setOpen(open === ply ? null : ply)} />
              return (
                <Fragment key={row}>
                  <div className={`number ${odd}`}>{row + 1}</div>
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
              )
            })}
            <button
              type="button"
              className="text-btn add-move"
              onClick={() => {
                addMove(game, moves.length)
                setOpen(moves.length)
              }}
            >
              <Icon name="plus" size={16} /> Add a move at the end
            </button>
          </div>
        )}
        <div className="review-actions">
          <button type="button" className="btn green" disabled={busy || checking} onClick={() => saveReviewGame(game)}>
            {busy === 'saving' ? 'Saving…' : 'Save to archive'}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => setAsking(true)}>
            {busy === 'discarding' ? <span className="spinner" /> : <Icon name="trash" />} Discard
          </button>
        </div>
      </section>

      {asking && (
        <Confirm
          title="Discard this game?"
          text={game.photo ? 'The photo and the moves are deleted. You cannot get them back.' : 'The moves are deleted. You cannot get them back.'}
          action="Discard"
          onConfirm={() => {
            setAsking(false)
            discardGame(game.id)
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  )
}
