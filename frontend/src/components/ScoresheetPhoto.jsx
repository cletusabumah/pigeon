import { useState } from 'react'

export default function ScoresheetPhoto({ src }) {
  const [zoomed, setZoomed] = useState(false)
  return (
    <div className="pigeon-photo">
      <div className={zoomed ? 'zoomed' : ''}>
        <img src={src} alt="Scoresheet as photographed" />
      </div>
      <button type="button" className="ghost" onClick={() => setZoomed(!zoomed)}>
        {zoomed ? 'Fit' : 'Zoom in'}
      </button>
    </div>
  )
}
