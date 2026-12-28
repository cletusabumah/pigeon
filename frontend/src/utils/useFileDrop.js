import { useEffect, useState } from 'react'

/**
 * Takes files that are dropped anywhere on the page. A file that nobody takes is opened by the browser, in place of Pigeon.
 * @param {(files: FileList) => void} onDrop
 * @returns {boolean} whether files are being held over the page
 */
export function useFileDrop(onDrop) {
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    const withFiles = (action) => (e) => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      action(e)
    }
    const listeners = Object.entries({
      dragover: withFiles(() => setDragging(true)),
      dragleave: withFiles((e) => !e.relatedTarget && setDragging(false)),
      drop: withFiles((e) => {
        setDragging(false)
        onDrop(e.dataTransfer.files)
      }),
    })
    listeners.forEach(([type, listener]) => window.addEventListener(type, listener))
    return () => listeners.forEach(([type, listener]) => window.removeEventListener(type, listener))
  })
  return dragging
}
