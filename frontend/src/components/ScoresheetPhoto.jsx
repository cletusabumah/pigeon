import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'

/** The photo of a sheet. `box` frames the move that is open, given as shares of the photo. */
export default function ScoresheetPhoto({ src, box }) {
  const [zoomed, setZoomed] = useState(false)
  const [loaded, setLoaded] = useState(false) // its size is not known before
  const frame = useRef(null)
  // The middle of the box as numbers: checking the game again makes a new box, and the photo should stay where it is.
  const x = box && box.left + box.width / 2
  const y = box && box.top + box.height / 2

  useEffect(() => {
    if (!loaded || x == null) return
    const { scrollWidth, scrollHeight, clientWidth, clientHeight } = frame.current
    frame.current.scrollTo({
      left: x * scrollWidth - clientWidth / 2,
      top: y * scrollHeight - clientHeight / 2,
      behavior: 'smooth',
    })
  }, [loaded, x, y, zoomed])

  return (
    <div className="photo">
      <div className="photo-frame" ref={frame} role="region" aria-label="Photo of the scoresheet" tabIndex={0}>
        <div className={`photo-sheet${zoomed ? ' zoomed' : ''}`}>
          <img src={src} alt="The scoresheet as you photographed it" onLoad={() => setLoaded(true)} />
          {box && (
            <span
              className="photo-box"
              style={{ left: `${100 * box.left}%`, top: `${100 * box.top}%`, width: `${100 * box.width}%`, height: `${100 * box.height}%` }}
            />
          )}
        </div>
      </div>
      <button type="button" className="icon-btn photo-zoom" aria-label={zoomed ? 'Make the photo smaller' : 'Make the photo larger'} onClick={() => setZoomed(!zoomed)}>
        <Icon name={zoomed ? 'zoomOut' : 'zoomIn'} size={24} />
      </button>
    </div>
  )
}
