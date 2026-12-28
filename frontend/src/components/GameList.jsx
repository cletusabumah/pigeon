import { outcomeFor, POINTS, showDate } from '../utils/games'
import Icon from './Icon'

const OUTCOMES = { won: ['plus', 'Won'], drew: ['equals', 'Drawn'], lost: ['minus', 'Lost'] }
const half = (points) => (points === 0.5 ? '½' : points)

function Player({ name, color, won }) {
  return (
    <span className={`player${won ? ' winner' : ''}`}>
      <i className={`pip ${color}`} />
      <span>{name}</span>
    </span>
  )
}

/** Games as a table on wide screens and as short entries on a phone. */
export default function GameList({ games, me, onOpen, onDownload, onDelete }) {
  return (
    <div className={`games${onDelete ? ' with-tools' : ''}`}>
      <div className="games-head" aria-hidden="true">
        <span>Players</span>
        <span>Result</span>
        <span>Moves</span>
        <span>Tournament</span>
        <span>Date</span>
      </div>
      <ul>
        {games.map((game) => {
          const points = POINTS[game.result]
          const [icon, outcome] = OUTCOMES[outcomeFor(game, me)] ?? []
          return (
            <li key={game.id}>
              <button type="button" className="game" onClick={() => onOpen(game)}>
                <span className="players">
                  <Player name={game.white} color="white" won={points?.[0] === 1} />
                  <Player name={game.black} color="black" won={points?.[1] === 1} />
                </span>
                <span className="result">
                  <span className="points">
                    <span>{points ? half(points[0]) : '–'}</span>
                    <span>{points ? half(points[1]) : '–'}</span>
                  </span>
                  {outcome && (
                    <span className={`outcome ${outcome.toLowerCase()}`} title={outcome}>
                      <Icon name={icon} size={14} />
                      <span className="sr-only">{outcome}</span>
                    </span>
                  )}
                </span>
                <span className="move-count">{Math.ceil(game.sans.length / 2)}</span>
                <span className="event">
                  <span>{game.event}</span>
                  {game.round ? <span className="dim">Round {game.round}</span> : null}
                </span>
                <span className="date">{showDate(game.date)}</span>
              </button>
              {onDelete && (
                <span className="game-tools">
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Download ${game.white} against ${game.black} as a PGN file`}
                    title="Download as PGN"
                    onClick={() => onDownload(game)}
                  >
                    <Icon name="download" />
                  </button>
                  <button type="button" className="icon-btn" aria-label={`Delete ${game.white} against ${game.black}`} title="Delete" onClick={() => onDelete(game)}>
                    <Icon name="trash" />
                  </button>
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
