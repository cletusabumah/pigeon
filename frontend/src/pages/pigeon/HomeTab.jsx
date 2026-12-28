import { useMemo, useState } from 'react'
import scoresheet from '../../assets/scoresheet.svg'
import ChessBoard from '../../components/ChessBoard'
import GameList from '../../components/GameList'
import Hero from '../../components/Hero'
import Icon from '../../components/Icon'
import MoveWithPiece from '../../components/MoveWithPiece'
import OpeningGames from '../../components/OpeningGames'
import { usePigeon } from '../../context/PigeonContext'
import { describeGames, statsFor } from '../../utils/games'
import { playThrough } from '../../utils/position'

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`
const finalPosition = (sans) => playThrough(sans).at(-1).fen

/** A large button with a picture. */
function Tile({ icon, title, text, children, onClick }) {
  return (
    <button type="button" className="tile" onClick={onClick}>
      <span className="tile-title">
        <Icon name={icon} size={22} /> {title}
      </span>
      <span className="tile-picture">{children}</span>
      <span className="tile-text">{text}</span>
    </button>
  )
}

function Tiles({ last }) {
  const { archive, reviewGames, opening, openTab } = usePigeon()
  const [waiting] = reviewGames
  const waitingFen = useMemo(() => waiting && finalPosition(waiting.moves.map((m) => m.san)), [waiting])
  const lastFen = useMemo(() => last && finalPosition(last.sans), [last])
  const expected = opening && archive.games.some((g) => g.status === 'needs_review')
  const paste = (
    <Tile icon="paste" title="Paste moves" text="From a PGN you have" onClick={() => openTab('paste')}>
      <span className="pgn-picture" aria-hidden="true">
        1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Na5 10. Bc2 c5 11. d4
      </span>
    </Tile>
  )
  return (
    <div className="tiles">
      <div className="tile scan-tile">
        <img src={scoresheet} alt="" />
        <button type="button" className="btn green wide" onClick={() => openTab('scan')}>
          <Icon name="camera" size={24} /> Scan a scoresheet
        </button>
      </div>
      {waiting ? (
        <Tile icon="review" title="Review" text={`${plural(reviewGames.length, 'game')} to check`} onClick={() => openTab('review')}>
          <ChessBoard mini fen={waitingFen} />
        </Tile>
      ) : expected ? (
        <Tile icon="review" title="Review" text="Opening your games…" onClick={() => openTab('review')}>
          <span className="tile-wait">
            <span className="spinner" />
          </span>
        </Tile>
      ) : (
        paste
      )}
      {last ? (
        <Tile icon="board" title="Latest game" text={`${last.white} – ${last.black}`} onClick={() => openTab(`archive/${last.id}`)}>
          <ChessBoard mini fen={lastFen} />
        </Tile>
      ) : (
        waiting && paste
      )}
    </div>
  )
}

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

export default function HomeTab() {
  const { archive, reviewGames, opening, profile, backendOnline, openTab } = usePigeon()
  const name = profile.name.trim()
  const games = useMemo(() => describeGames(archive), [archive])
  const stats = useMemo(() => statsFor(games, name), [games, name])

  // Without saved games it takes a moment longer to know whether some are still waiting to be checked.
  if (backendOnline !== false && (!archive.loaded || (opening && !games.length))) {
    return (
      <OpeningGames
        title={
          <h1 className="page-title">
            <Icon name="home" size={30} /> Home
          </h1>
        }
      />
    )
  }
  if (!games.length && !reviewGames.length) return <Hero onScan={() => openTab('scan')} onPaste={() => openTab('paste')} />

  const knowsMe = stats.games > 0 || stats.openings.white.length > 0 || stats.openings.black.length > 0
  const ratings = [
    ['FIDE', profile.fide_rating],
    ['Chess.com', profile.chesscom_rating],
    ['Lichess', profile.lichess_rating],
  ].filter(([, rating]) => rating)

  return (
    <>
      <header className="me">
        <span className="avatar" aria-hidden="true">
          {name ? name[0].toUpperCase() : <Icon name="profile" size={34} />}
        </span>
        <div>
          <h1>{name || 'Your games'}</h1>
          <p className="me-facts dim">
            <span>{plural(games.length, 'game')} saved</span>
            {ratings.map(([site, rating]) => (
              <span key={site}>
                {site} {rating}
              </span>
            ))}
          </p>
        </div>
      </header>
      <div className={games.length ? 'columns home' : undefined}>
        <div className="side">
          <Tiles last={games[0]} />
          <section className="panel">
            <div className="panel-head">
              <h2>Recent games</h2>
              {games.length > 0 && (
                <button type="button" className="text-btn" onClick={() => openTab('archive')}>
                  All games <Icon name="right" size={14} />
                </button>
              )}
            </div>
            {games.length ? (
              <GameList games={games.slice(0, 6)} me={name} onOpen={(game) => openTab(`archive/${game.id}`)} />
            ) : (
              <p className="panel-body soft">Games you save after checking them appear here.</p>
            )}
          </section>
        </div>
        <div className="side">
          {stats.games > 0 && <Stats stats={stats} />}
          {knowsMe && <Openings openings={stats.openings} />}
          {!knowsMe && games.length > 0 && (
            <section className="panel panel-body ask-name">
              <h2>{name ? 'No results yet' : 'Which player are you?'}</h2>
              <p className="soft">
                {name
                  ? `No saved game has “${name}” as White or Black. The name in your profile has to be the one in your games.`
                  : 'Add your name the way you write it on your scoresheets, and your results and openings appear here.'}
              </p>
              <button type="button" className="btn wide" onClick={() => openTab('profile')}>
                {name ? 'Change your name' : 'Add your name'}
              </button>
            </section>
          )}
        </div>
      </div>
    </>
  )
}
