import { useEffect, useMemo, useRef, useState } from 'react'
import ChessBoard from '../../components/ChessBoard'
import Icon from '../../components/Icon'
import MoveWithPiece from '../../components/MoveWithPiece'
import PlayerBar from '../../components/PlayerBar'
import { usePigeon } from '../../context/PigeonContext'
import { downloadText } from '../../utils/chessMoves'
import { NO_EVENT, POINTS, showDate, sideOf } from '../../utils/games'
import { playThrough } from '../../utils/position'
import { useArrowKeys } from '../../utils/useArrowKeys'

const PACE = 1200 // milliseconds per move when the game plays by itself

export default function ReplayPanel({ game, onClose, onDelete }) {
  const { profile } = usePigeon()
  const steps = useMemo(() => playThrough(game.sans), [game.sans])
  const last = steps.length - 1
  const [{ step, slide }, setAt] = useState({ step: 0 })
  const [flipped, setFlipped] = useState(sideOf(game, profile.name) === 1)
  const [playing, setPlaying] = useState(false)
  const running = playing && step < last
  const list = useRef(null)
  const active = useRef(null)

  const go = (to) => {
    const next = Math.max(0, Math.min(last, to))
    const { from, to: square } = steps[Math.max(step, next)]
    // Only a single move can be followed with the eye. Going back, the piece returns.
    setAt({ step: next, slide: { 1: { from, to: square }, [-1]: { from: square, to: from } }[next - step] })
  }
  const goBy = (by) => {
    setPlaying(false)
    go(step + by)
  }
  useArrowKeys((by) => goBy(by))

  useEffect(() => {
    if (!running) return undefined
    const id = setTimeout(() => go(step + 1), PACE)
    return () => clearTimeout(id)
  })

  // Keeps the current move visible, without moving the page.
  useEffect(() => {
    const { current: box } = list
    const place = active.current ? active.current.offsetTop - box.clientHeight / 2 : 0
    box.scrollTo({ top: place, behavior: 'smooth' })
  }, [step])

  const points = POINTS[game.result]
  const now = steps[step]
  const player = (side) => <PlayerBar name={side ? game.black : game.white} color={side ? 'black' : 'white'} step={now} score={step === last ? points?.[side] : null} />
  const move = (ply) =>
    game.sans[ply] && (
      <button
        type="button"
        className={`move${ply % 4 > 1 ? ' odd' : ''}`}
        aria-current={step === ply + 1}
        ref={step === ply + 1 ? active : null}
        onClick={() => {
          setPlaying(false)
          go(ply + 1)
        }}
      >
        <span>
          <MoveWithPiece san={game.sans[ply]} />
        </span>
      </button>
    )

  return (
    <>
      <button type="button" className="text-btn" onClick={onClose}>
        <Icon name="left" size={16} /> Archive
      </button>
      <div className="replay">
        <div className="replay-board">
          {player(flipped ? 0 : 1)}
          <ChessBoard fen={now.fen} flipped={flipped} move={now} slide={slide} label={step ? `The position after ${Math.ceil(step / 2)}${step % 2 ? '. ' : '… '}${game.sans[step - 1]}` : 'The starting position'} />
          {player(flipped ? 1 : 0)}
        </div>
        <section className="panel replay-panel">
          <div className="replay-title">
            <h1>
              {game.white} – {game.black}
            </h1>
            <p className="me-facts dim">
              {game.event !== NO_EVENT && <span>{game.event}</span>}
              {game.round ? <span>Round {game.round}</span> : null}
              {game.board ? <span>Board {game.board}</span> : null}
              {game.date && <span>{showDate(game.date)}</span>}
            </p>
          </div>
          <div className="moves replay-moves" ref={list}>
            {game.sans.map(
              (_, ply) =>
                ply % 2 === 0 && (
                  <div key={ply} className="move-row">
                    <div className={`number${ply % 4 > 1 ? ' odd' : ''}`}>{ply / 2 + 1}</div>
                    {move(ply)}
                    {move(ply + 1) ?? <div className={ply % 4 > 1 ? 'odd' : undefined} />}
                  </div>
                )
            )}
            {points && <p className="final">{points.map((p) => (p === 0.5 ? '½' : p)).join('–')}</p>}
          </div>
          <div className="replay-actions">
            <div className="controls">
              <button type="button" className="btn" aria-label="To the start" disabled={!step} onClick={() => goBy(-Infinity)}>
                <Icon name="first" size={22} />
              </button>
              <button type="button" className="btn" aria-label="One move back" disabled={!step} onClick={() => goBy(-1)}>
                <Icon name="back" size={22} />
              </button>
              <button
                type="button"
                className="btn"
                aria-label={running ? 'Pause' : 'Play the game'}
                onClick={() => {
                  if (step === last) go(0)
                  setPlaying(!running)
                }}
              >
                <Icon name={running ? 'pause' : 'play'} size={22} />
              </button>
              <button type="button" className="btn" aria-label="One move forward" disabled={step === last} onClick={() => goBy(1)}>
                <Icon name="forward" size={22} />
              </button>
              <button type="button" className="btn" aria-label="To the end" disabled={step === last} onClick={() => goBy(Infinity)}>
                <Icon name="last" size={22} />
              </button>
            </div>
            <div className="replay-extras">
              <button type="button" className="text-btn" onClick={() => setFlipped(!flipped)}>
                <Icon name="flip" size={18} /> Flip board
              </button>
              <button type="button" className="text-btn" onClick={() => downloadText(`${game.white}_vs_${game.black}.pgn`, game.pgn)}>
                <Icon name="download" size={18} /> Download PGN
              </button>
              <button type="button" className="text-btn" onClick={onDelete}>
                <Icon name="trash" size={18} /> Delete
              </button>
            </div>
          </div>
        </section>
      </div>
    </>
  )
}
