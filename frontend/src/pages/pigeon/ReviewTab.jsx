import { useState } from 'react'
import Empty from '../../components/Empty'
import Icon from '../../components/Icon'
import Loading from '../../components/Loading'
import { ON_PAGES } from '../../config'
import { usePigeon } from '../../context/PigeonContext'
import ReviewGame from './ReviewGame'

const isMarked = (m) => m.status === 'fixed' || m.status === 'unsure'

/** How far a game is: red while a move is open, yellow while one should be compared, then green. */
function Progress({ moves }) {
  const open = moves.filter((m) => m.status === 'problem').length
  const marked = moves.filter(isMarked).length
  if (open) return <span className="count bad">{open}</span>
  if (marked) return <span className="count warn">{marked}</span>
  return <Icon name="check" size={16} />
}

export default function ReviewTab() {
  const { reviewGames, opening, pollReviewQueue, backendOnline, openTab } = usePigeon()
  const [chosen, setChosen] = useState(null)
  const game = reviewGames.find((g) => g.id === chosen) ?? reviewGames[0]
  const syncs = backendOnline && !ON_PAGES

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">
          <Icon name="review" size={30} /> Review
        </h1>
        {syncs && (
          <button type="button" className="text-btn" title="Scans from your other devices appear here by themselves" onClick={pollReviewQueue}>
            <Icon name="turn" size={16} /> Check for new scans
          </button>
        )}
      </div>
      {!game && opening && <Loading>Opening your games…</Loading>}
      {!game && !opening && (
        <Empty
          title="Nothing to check"
          actions={
            <>
              <button type="button" className="btn green wide" onClick={() => openTab('scan')}>
                <Icon name="camera" size={24} /> Scan a scoresheet
              </button>
              <button type="button" className="btn wide" onClick={() => openTab('paste')}>
                <Icon name="paste" /> Paste moves
              </button>
            </>
          }
        >
          A game that you scan or paste comes here first, so that you can check it and add the names.
        </Empty>
      )}
      {reviewGames.length > 1 && (
        <div className="game-switch" role="group" aria-label="Games to check">
          {reviewGames.map((g, i) => (
            <button key={g.id} type="button" aria-pressed={g === game} onClick={() => setChosen(g.id)}>
              {g.white || g.black ? `${g.white || '?'} – ${g.black || '?'}` : `Game ${i + 1}`}
              <Progress moves={g.moves} />
            </button>
          ))}
        </div>
      )}
      {game && <ReviewGame key={game.id} game={game} />}
    </>
  )
}
