import { useEffect } from 'react'
import Icon from '../components/Icon'
import Logo from '../components/Logo'
import { PigeonProvider, usePigeon } from '../context/PigeonContext'
import ArchiveTab from './pigeon/ArchiveTab'
import HomeTab from './pigeon/HomeTab'
import ProfileTab from './pigeon/ProfileTab'
import ReviewTab from './pigeon/ReviewTab'
import ScanTab from './pigeon/ScanTab'

const MENU = [
  ['home', 'Home'],
  ['scan', 'Scan'],
  ['review', 'Review'],
  ['archive', 'Archive'],
  ['profile', 'Profile'],
]
const SCREENS = { home: HomeTab, scan: ScanTab, paste: ScanTab, review: ReviewTab, archive: ArchiveTab, profile: ProfileTab }

function Shell() {
  const { tab, gameId, openTab, toast, reviewGames } = usePigeon()
  const Screen = SCREENS[tab]
  const inMenu = tab === 'paste' ? 'scan' : tab
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [inMenu, gameId])
  useEffect(() => {
    document.title = inMenu === 'home' ? 'Pigeon' : `${MENU.find(([id]) => id === inMenu)[1]} | Pigeon`
  }, [inMenu])

  return (
    <div className={`app${gameId ? ' in-game' : ''}`}>
      <header className="brand">
        <Logo />
      </header>
      <nav className="menu" aria-label="Main menu">
        {MENU.map(([id, label]) => (
          <button key={id} type="button" aria-current={id === inMenu ? 'page' : undefined} onClick={() => openTab(id)}>
            <Icon name={id} size={26} />
            <span>{label}</span>
            {id === 'review' && reviewGames.length > 0 && (
              <span className="badge">
                {reviewGames.length}
                <span className="sr-only"> waiting</span>
              </span>
            )}
          </button>
        ))}
      </nav>
      <main className="page">
        <Screen />
      </main>
      <div className={`toast${toast ? ' shown' : ''}`} role="status">
        {toast}
      </div>
    </div>
  )
}

export default function PigeonApp() {
  return (
    <PigeonProvider>
      <Shell />
    </PigeonProvider>
  )
}
