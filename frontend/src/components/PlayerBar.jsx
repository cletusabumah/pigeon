import { captured } from '../utils/position'
import { PIECES } from './pieces'

/** Who sits on this side of the board, and what they have taken so far. */
export default function PlayerBar({ name, color, step, score }) {
  const { byWhite, byBlack, lead } = captured(step)
  const white = color === 'white'
  const ahead = white ? lead : -lead
  return (
    <div className="player-bar">
      <span className={`seat ${color}`}>
        <img src={PIECES[white ? 'wP' : 'bP']} alt="" />
      </span>
      <div className="player-info">
        <strong>{name}</strong>
        <span className="taken" aria-hidden="true">
          {(white ? byWhite : byBlack).map((piece, i) => (
            <i key={i} className={piece[1]} style={{ '--shape': `url("${PIECES[piece]}")` }} />
          ))}
          {ahead > 0 && `+${ahead}`}
        </span>
      </div>
      {score != null && <span className="player-score">{score === 0.5 ? '½' : score}</span>}
    </div>
  )
}
