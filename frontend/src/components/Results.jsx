import { useMemo, useState } from 'react'
import { usePigeon } from '../context/PigeonContext'
import { describeGames, plural, statsFor } from '../utils/games'
import MoveWithPiece from './MoveWithPiece'

function Rate({ label, tally }) {
  const share = tally.games ? Math.round((100 * tally.points) / tally.games) : null
  return (
    <div className="rate">
      <span>{label}</span>
      <span className="track">
        <span className="fill" style={{ width: `${share ?? 0}%` }} />
      </span>
      <strong>{share === null ? '–' : `${share}%`}</strong>
    </div>
  )
}

function Stats({ stats }) {
  const parts = [
    ['won', stats.won],
    ['drew', stats.drew],
    ['lost', stats.lost],
  ]
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Results</h2>
        <span className="dim">{plural(stats.games, 'game')}</span>
      </div>
      <div className="panel-body stats">
        <div>
          <div className="wdl" aria-hidden="true">
            {parts.map(([name, count]) => count > 0 && <span key={name} className={name} style={{ flexGrow: count }} />)}
          </div>
          <dl className="wdl-legend">
            {parts.map(([name, count]) => (
              <div key={name}>
                <dt>
                  <i className={name} /> {{ won: 'Won', drew: 'Drawn', lost: 'Lost' }[name]}
                </dt>
                <dd>{count}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="rates">
          <h3>Points scored</h3>
          <Rate label="All games" tally={stats} />
          <Rate label="As White" tally={stats.asWhite} />
          <Rate label="As Black" tally={stats.asBlack} />
        </div>
        {(stats.bestEvent || stats.bestOpponent) && (
          <dl className="bests">
            {stats.bestEvent && (
              <div>
                <dt>Best tournament</dt>
                <dd>
                  {stats.bestEvent.name}
                  <span className="dim">
                    {stats.bestEvent.points} out of {stats.bestEvent.games}
                  </span>
                </dd>
              </div>
            )}
            {stats.bestOpponent && (
              <div>
                <dt>Best score against</dt>
                <dd>
                  {stats.bestOpponent.name}
                  <span className="dim">
                    {stats.bestOpponent.won} won, {stats.bestOpponent.drew} drawn, {stats.bestOpponent.lost} lost
                  </span>
                </dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </section>
  )
}

function Openings({ openings }) {
  const [side, setSide] = useState('white')
  const most = openings[side][0]?.[1]
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Openings</h2>
        <div className="switch">
          {['white', 'black'].map((s) => (
            <button key={s} type="button" aria-pressed={s === side} onClick={() => setSide(s)}>
              {s === 'white' ? 'White' : 'Black'}
            </button>
          ))}
        </div>
      </div>
      <div className="panel-body">
        <p className="dim">Your first moves as {side === 'white' ? 'White' : 'Black'}</p>
        {most ? (
          <ul className="openings">
            {openings[side].map(([moves, count]) => (
              <li key={moves}>
                <span className="opening-moves">
                  {moves.split(' ').map((san, i) => (
                    <span key={i}>
                      <MoveWithPiece san={san} />
                    </span>
                  ))}
                </span>
                <span className="track">
                  <span className="fill" style={{ width: `${(100 * count) / most}%` }} />
                </span>
                <strong>{count}×</strong>
              </li>
            ))}
          </ul>
        ) : (
          <p className="soft openings">No games with this color yet.</p>
        )}
      </div>
    </section>
  )
}

/** What the saved games say about the player. For that, the name in the profile has to be the one in the games. */
export default function Results() {
  const { archive, profile } = usePigeon()
  const name = profile.name.trim()
  const games = useMemo(() => describeGames(archive), [archive])
  const stats = useMemo(() => statsFor(games, name), [games, name])
  if (!games.length) return null

  const found = stats.games > 0 || stats.openings.white.length > 0 || stats.openings.black.length > 0
  return (
    <div className="side">
      {stats.games > 0 && <Stats stats={stats} />}
      {found && <Openings openings={stats.openings} />}
      {!found && (
        <section className="panel panel-body no-results">
          <h2>{name ? 'No results yet' : 'Which player are you?'}</h2>
          <p className="soft">
            {name
              ? `No saved game has “${name}” as White or Black. The name in your profile has to be the one in your games.`
              : 'Add your name the way you write it on your scoresheets, and your results and openings appear here.'}
          </p>
        </section>
      )}
    </div>
  )
}
