import { useMemo } from 'react'
import Cover from '../../components/Cover'
import GameList from '../../components/GameList'
import Hero from '../../components/Hero'
import Icon from '../../components/Icon'
import OpeningGames from '../../components/OpeningGames'
import { usePigeon } from '../../context/PigeonContext'
import { describeGames, plural } from '../../utils/games'

export default function HomeTab() {
  const { archive, reviewGames, opening, profile, backendOnline, openTab } = usePigeon()
  const games = useMemo(() => describeGames(archive), [archive])

  // Without any games it takes a moment longer to know whether some are still waiting to be checked.
  if (backendOnline !== false && (!archive.loaded || (opening && !games.length && !reviewGames.length))) {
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

  return (
    <div className="home">
      <Cover count={games.length} />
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
          <GameList games={games.slice(0, 6)} me={profile.name.trim()} onOpen={(game) => openTab(`archive/${game.id}`)} />
        ) : (
          <div className="panel-body first-games">
            <p className="soft">Games you save after checking them appear here.</p>
            <button type="button" className="btn" onClick={() => openTab('review')}>
              <Icon name="review" /> Check {plural(reviewGames.length, 'game')}
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
