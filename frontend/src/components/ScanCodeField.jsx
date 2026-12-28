import { useState } from 'react'
import { getScanCode, setScanCode } from '../api/browserApi'
import { usePigeon } from '../context/PigeonContext'

/** The code that lets this browser use the scan service. Whoever runs the site hands it out. */
export default function ScanCodeField() {
  const { showToast } = usePigeon()
  const [code, setCode] = useState(getScanCode)

  return (
    <form
      className="field-and-button"
      onSubmit={(e) => {
        e.preventDefault()
        setScanCode(code)
        showToast('Access code saved in this browser')
      }}
    >
      <label className="field">
        <span>Scan access code</span>
        <input id="scan-code" type="text" autoCapitalize="none" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
      </label>
      <button type="submit" className="btn">
        Save code
      </button>
    </form>
  )
}
