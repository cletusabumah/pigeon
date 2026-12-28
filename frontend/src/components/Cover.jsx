import { usePigeon } from '../context/PigeonContext'
import { plural } from '../utils/games'
import Icon from './Icon'
import SheetAndBoard from './SheetAndBoard'

/** The player in front of the picture from the first visit, with the way to the next game. */
export default function Cover({ count }) {
  const { profile, openTab } = usePigeon()
  const name = profile.name.trim()
  const ratings = [
    ['FIDE', profile.fide_rating],
    ['Chess.com', profile.chesscom_rating],
    ['Lichess', profile.lichess_rating],
  ].filter(([, rating]) => rating)

  return (
    <section className="panel cover">
      <div className="cover-text">
        <span className="avatar" aria-hidden="true">
          {name ? name[0].toUpperCase() : <Icon name="profile" size={40} />}
        </span>
        <div>
          <h1>{name || 'Your games'}</h1>
          <p className="facts dim">
            <span>{plural(count, 'game')} saved</span>
            {ratings.map(([site, rating]) => (
              <span key={site}>
                {site} {rating}
              </span>
            ))}
          </p>
          {!name && (
            <button type="button" className="text-btn" onClick={() => openTab('profile')}>
              Add your name <Icon name="right" size={14} />
            </button>
          )}
        </div>
        <div className="cover-buttons">
          <button type="button" className="btn green" onClick={() => openTab('scan')}>
            <Icon name="camera" size={24} /> Scan a scoresheet
          </button>
          <button type="button" className="btn" onClick={() => openTab('paste')}>
            <Icon name="paste" />
            <span>
              Paste<span className="cover-more"> moves</span>
            </span>
          </button>
        </div>
      </div>
      <div className="cover-picture">
        <SheetAndBoard />
      </div>
    </section>
  )
}
