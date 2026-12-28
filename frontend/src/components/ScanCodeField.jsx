import { useState } from 'react'
import { getScanCode, setScanCode } from '../api/browserApi'
import { usePigeon } from '../context/PigeonContext'

/** The code that lets this browser use the scan service. Whoever runs the site hands it out. */
export default function ScanCodeField() {
  const { showToast } = usePigeon()
  const [code, setCode] = useState(getScanCode)

  return (
    <form
      className="pigeon-field-row"
      onSubmit={(e) => {
        e.preventDefault()
        setScanCode(code)
        showToast('Access code saved in this browser')
      }}
    >
      <div>
        <label htmlFor="scan-code">Scan access code</label>
        <input id="scan-code" type="text" autoCapitalize="none" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end' }}>
        <button type="submit" className="ghost">
          Save code
        </button>
      </div>
    </form>
  )
}
