import { useRef, useState } from 'react'
import { getScanCode } from '../../api/browserApi'
import ScanCodeField from '../../components/ScanCodeField'
import { ON_PAGES, USES_SCAN_SERVICE } from '../../config'
import { usePigeon } from '../../context/PigeonContext'
import { aboutReader } from '../../scan/readers'
import { isWaiting } from '../../scan/queue'
import { pgnToLocalGame } from '../../utils/chessMoves'

const STATUS = {
  pending: ['pending', 'queued'],
  processing: ['pending', 'reading…'],
  ok: ['ok', 'clean'],
  flagged: ['err', 'needs review'],
  failed: ['err', 'failed'],
}

export default function ScanTab() {
  const {
    pendingImages,
    addPendingFiles,
    clearPending,
    turnPending,
    removePending,
    processPendingImages,
    provider,
    addReviewGame,
    showToast,
  } = usePigeon()
  const fileRef = useRef(null)
  const cameraRef = useRef(null)
  const [pgnPaste, setPgnPaste] = useState('')

  const processing = pendingImages.find((p) => p.status === 'processing')
  const waiting = pendingImages.filter(isWaiting)
  const needsCode = USES_SCAN_SERVICE && (!getScanCode() || pendingImages.some((p) => p.errorCode === 'access'))

  async function addPgn() {
    if (!pgnPaste.trim()) return
    const parsed = pgnToLocalGame(pgnPaste)
    if (!parsed) {
      showToast('Could not parse that PGN')
      return
    }
    try {
      await addReviewGame(parsed)
      setPgnPaste('')
      showToast('PGN added to review queue')
    } catch (err) {
      showToast(err.message)
    }
  }

  return (
    <>
      <div className="pigeon-card" data-label="Bulk Scan">
        <p style={{ fontSize: 13, opacity: 0.75, marginBottom: 10 }}>
          Photograph the whole sheet from above, in good light, so that it fills the frame. Pigeon reads the
          moves, checks them against the rules of chess, and shows you anything it is not sure about.
        </p>
        <p className="pigeon-note">{aboutReader(provider)}</p>
        {needsCode && <ScanCodeField />}
        <div
          className="pigeon-drop-zone"
          role="button"
          tabIndex={0}
          onClick={() => fileRef.current?.click()}
          onKeyDown={(e) => e.key === 'Enter' && fileRef.current?.click()}
        >
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#3a3229" strokeWidth="1.5">
            <path d="M12 5v14M5 12l7-7 7 7" />
          </svg>
          <div className="mono" style={{ fontSize: 12 }}>
            Click to choose photos (multiple allowed)
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
          <button type="button" className="ghost" style={{ flex: 1 }} onClick={() => cameraRef.current?.click()}>
            📷 Take photo
          </button>
          <button type="button" className="ghost" style={{ flex: 1 }} onClick={() => fileRef.current?.click()}>
            🖼 Choose from library
          </button>
        </div>
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            addPendingFiles(e.target.files)
            e.target.value = ''
          }}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          multiple
          hidden
          onChange={(e) => {
            addPendingFiles(e.target.files)
            e.target.value = ''
          }}
        />
        {pendingImages.length > 0 && (
          <div className="pigeon-thumb-row">
            {pendingImages.map((p) => {
              const [cls, label] = STATUS[p.status]
              return (
                <div key={p.id}>
                  <div className="pigeon-thumb">
                    <img src={p.dataUrl} alt="" style={{ transform: `rotate(${p.turns * 90}deg)` }} />
                    <div className={`status ${cls}`}>{label}</div>
                  </div>
                  {p.status !== 'processing' && (
                    <div className="pigeon-thumb-actions">
                      <button type="button" aria-label="Turn this photo" onClick={() => turnPending(p)}>
                        ↻
                      </button>
                      <button type="button" aria-label="Remove this photo" onClick={() => removePending(p)}>
                        ✕
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
        {pendingImages.map(
          (p, i) =>
            (p.errorMsg || (p.warning && p.status === 'pending')) && (
              <p key={p.id} className={`pigeon-note ${p.errorMsg ? 'bad' : ''}`} role="status">
                {pendingImages.length > 1 ? `Photo ${i + 1}: ` : ''}
                {p.errorMsg || p.warning}
              </p>
            )
        )}
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="primary" disabled={!waiting.length || !!processing} onClick={processPendingImages}>
            {processing ? (
              <>
                <span className="pigeon-spinner" />{' '}
                {processing.rows ? `Reading move ${processing.rows}…` : 'Looking at the sheet…'}
              </>
            ) : waiting.length && waiting.every((p) => p.status === 'failed') ? (
              'Try again'
            ) : (
              'Extract games'
            )}
          </button>
          {pendingImages.length > 0 && !processing && (
            <button type="button" className="ghost" style={{ marginTop: 14 }} onClick={clearPending}>
              Clear queue
            </button>
          )}
        </div>
      </div>

      {ON_PAGES && (
        <p className="pigeon-note">
          Pigeon saves your photos and games only in this browser, so download the PGNs you want to keep: clearing the browser&apos;s data deletes them, and Safari
          may do that by itself when you have not opened Pigeon for a week.
        </p>
      )}

      <div className="pigeon-card" data-label="Paste PGN">
        <textarea
          value={pgnPaste}
          onChange={(e) => setPgnPaste(e.target.value)}
          placeholder={'[Event "Mombasa Open 2024"]\n[White "..."]\n[Black "..."]\n1. e4 e5 2. Nf3 ...'}
        />
        <button type="button" className="primary" onClick={addPgn}>
          Add to review
        </button>
      </div>
    </>
  )
}
