import { usePigeon } from '../context/PigeonContext'
import Empty from './Empty'
import Loading from './Loading'

/** Stands in for the saved games until they are here. Under `title`, it says so if they could not be loaded. */
export default function OpeningGames({ title }) {
  const { archive, loadArchive } = usePigeon()
  if (!archive.error) return <Loading>Opening your games…</Loading>
  return (
    <>
      {title}
      <Empty
        title="Your games could not be loaded"
        actions={
          <button type="button" className="btn green wide" onClick={loadArchive}>
            Try again
          </button>
        }
      >
        The reason given was “{archive.error}”.
      </Empty>
    </>
  )
}
