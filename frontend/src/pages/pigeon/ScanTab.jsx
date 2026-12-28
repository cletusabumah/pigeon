import { useRef, useState } from 'react'
import { getScanCode } from '../../api/browserApi'
import scoresheet from '../../assets/scoresheet.svg'
import Icon from '../../components/Icon'
import ScanCodeField from '../../components/ScanCodeField'
import Tabs from '../../components/Tabs'
import { ON_PAGES, USES_SCAN_SERVICE } from '../../config'
import { usePigeon } from '../../context/PigeonContext'
import { isWaiting } from '../../scan/queue'
import { aboutReader } from '../../scan/readers'
import { pgnToLocalGame } from '../../utils/chessMoves'

// On a phone or tablet, taking a photo comes first.
const HAS_CAMERA = matchMedia('(pointer: coarse)').matches

/** What to say about a photo: [icon, kind of note, text]. */
function noteOn({ status, rows, warning, errorMsg }) {
  if (errorMsg) return ['alert', 'bad', errorMsg]
  if (status === 'processing') return [null, '', rows ? `Reading move ${rows}…` : 'Looking for the moves…']
  if (status === 'ok') return ['check', 'good', 'Read. The game is in Review.']
  if (status === 'flagged') return ['check', 'good', 'Read. Some moves need an answer in Review.']
  return warning ? ['alert', 'warn', warning] : [null, '', 'Ready to scan']
}

function Photo({ photo, title }) {
  const { turnPending, removePending } = usePigeon()
  const [icon, kind, text] = noteOn(photo)
  const reading = photo.status === 'processing'
  return (
    <li className="photo-entry">
      <span className={`thumb${reading ? ' reading' : ''}`}>
        <img src={photo.dataUrl} alt="" style={{ rotate: `${photo.turns * 90}deg` }} />
      </span>
      <strong>{title}</strong>
      {!reading && (
        <div className="photo-actions">
          <button type="button" className="icon-btn" aria-label={`Turn: ${title}`} title="Turn" onClick={() => turnPending(photo)}>
            <Icon name="turn" />
          </button>
          <button type="button" className="icon-btn" aria-label={`Remove: ${title}`} title="Remove" onClick={() => removePending(photo)}>
            <Icon name="close" />
          </button>
        </div>
      )}
      <p className={`note ${kind}`} role="status">
        {reading && <span className="spinner" />}
        {icon && <Icon name={icon} size={18} />}
        {text}
      </p>
    </li>
  )
}

function Photos() {
  const { pendingImages: photos, addPendingFiles, clearPending, processPendingImages, openTab, showToast } = usePigeon()
  const library = useRef(null)
  const camera = useRef(null)
  const [dragging, setDragging] = useState(false)

  const reading = photos.findIndex((p) => p.status === 'processing')
  const waiting = photos.filter(isWaiting)
  const needsCode = USES_SCAN_SERVICE && (!getScanCode() || photos.some((p) => p.errorCode === 'access'))
  const add = (files) => {
    const pictures = [...files].filter((f) => f.type.startsWith('image/') || /\.hei[cf]$/i.test(f.name))
    if (pictures.length) addPendingFiles(pictures)
    else if (files.length) showToast('That is not a photo. Pigeon reads pictures, for example JPG or PNG.')
  }
  const picker = (ref, options) => (
    <input
      ref={ref}
      type="file"
      accept="image/*"
      hidden
      {...options}
      onChange={(e) => {
        add(e.target.files)
        e.target.value = ''
      }}
    />
  )
  const empty = !photos.length
  const main = (first) => `btn wide${empty && first ? ' green' : ''}`
  const pickers = (
    <>
      {HAS_CAMERA && (
        <button type="button" className={main(true)} onClick={() => camera.current.click()}>
          <Icon name="camera" size={empty ? 24 : 20} /> {empty ? 'Take a photo' : 'Take another'}
        </button>
      )}
      <button type="button" className={main(!HAS_CAMERA)} onClick={() => library.current.click()}>
        <Icon name="photos" size={empty && !HAS_CAMERA ? 24 : 20} /> {empty ? 'Choose photos' : 'Add photos'}
      </button>
    </>
  )

  return (
    <div
      className={`panel-body scan-photos${dragging ? ' dragging' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        add(e.dataTransfer.files)
      }}
    >
      {needsCode && <ScanCodeField />}
      {empty ? (
        <div className="drop">
          <span className="viewfinder">
            <img src={scoresheet} alt="" />
          </span>
          <div className="drop-text">
            <h2>{HAS_CAMERA ? 'Photograph your scoresheet' : 'Add photos of your scoresheets'}</h2>
            <p className="soft">
              {HAS_CAMERA ? 'Hold the phone right above it, so that the sheet fills the picture.' : 'Choose them from this computer, or drop them here.'}
            </p>
            {pickers}
          </div>
        </div>
      ) : (
        <>
          <ul className="photo-list">
            {photos.map((p, i) => (
              <Photo key={p.id} photo={p} title={photos.length > 1 ? `Photo ${i + 1}` : 'Your photo'} />
            ))}
          </ul>
          <div className="photo-pickers">{pickers}</div>
          {reading >= 0 ? (
            <button type="button" className="btn green wide busy" disabled>
              <span className="spinner" /> {photos.length > 1 ? `Reading photo ${reading + 1} of ${photos.length}…` : 'Reading…'}
            </button>
          ) : waiting.length ? (
            <button type="button" className="btn green wide" onClick={processPendingImages}>
              {waiting.every((p) => p.status === 'failed') ? 'Try again' : `Scan ${waiting.length > 1 ? `${waiting.length} photos` : 'photo'}`}
            </button>
          ) : (
            <button type="button" className="btn green wide" onClick={() => openTab('review')}>
              Go to Review
            </button>
          )}
          {reading < 0 && (
            <button type="button" className="text-btn" onClick={clearPending}>
              Remove {photos.length > 1 ? 'all photos' : 'the photo'}
            </button>
          )}
        </>
      )}
      {picker(camera, { capture: 'environment' })}
      {picker(library, { multiple: true })}
    </div>
  )
}

function Paste() {
  const { addReviewGame, showToast } = usePigeon()
  const [pgn, setPgn] = useState('')

  async function add(e) {
    e.preventDefault()
    const game = pgnToLocalGame(pgn)
    if (!game) {
      showToast('These moves could not be read. Paste one game as a PGN, starting at move 1.')
      return
    }
    try {
      await addReviewGame(game)
      setPgn('')
    } catch (err) {
      showToast(err.message)
    }
  }

  return (
    <form className="panel-body paste" onSubmit={add}>
      <label className="field">
        <span>One game as a PGN, with or without the lines in brackets</span>
        <textarea
          rows={12}
          value={pgn}
          onChange={(e) => setPgn(e.target.value)}
          spellCheck={false}
          autoCapitalize="none"
          placeholder={'[Event "Mombasa Open 2024"]\n[White "..."]\n[Black "..."]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6'}
        />
      </label>
      <button type="submit" className="btn green wide" disabled={!pgn.trim()}>
        Add to review
      </button>
    </form>
  )
}

export default function ScanTab() {
  const { tab, openTab, provider } = usePigeon()
  return (
    <>
      <h1 className="page-title">
        <Icon name="scan" size={30} /> Scan
      </h1>
      <div className="columns">
        <section className="panel">
          <Tabs
            label="How to add a game"
            tabs={[
              ['scan', 'Photo'],
              ['paste', 'Paste moves'],
            ]}
            current={tab}
            onChange={openTab}
          />
          {tab === 'paste' ? <Paste /> : <Photos />}
        </section>
        <div className="side">
          <section className="panel panel-body tips">
            <h2>For a good scan</h2>
            <ul>
              <li className="note">
                <Icon name="check" size={18} /> The whole table of moves is in the picture.
              </li>
              <li className="note">
                <Icon name="check" size={18} /> The sheet lies flat, in good light and without shadows.
              </li>
              <li className="note">
                <Icon name="check" size={18} /> The photo is sharp enough to read it yourself.
              </li>
            </ul>
            <p className="note">
              <Icon name="lock" size={18} /> {aboutReader(provider)}
            </p>
          </section>
          {ON_PAGES && (
            <section className="panel panel-body tips">
              <h2>Keep your games safe</h2>
              <p className="note">
                <Icon name="download" size={18} />
                Pigeon saves your photos and games only in this browser, so download the PGNs you want to keep: clearing the browser&apos;s
                data deletes them, and Safari may do that by itself when you have not opened Pigeon for a week.
              </p>
            </section>
          )}
        </div>
      </div>
    </>
  )
}
