import { useEffect, useRef } from 'react'

/** Asks before something that cannot be undone. */
export default function Confirm({ title, text, action, onConfirm, onClose }) {
  const dialog = useRef(null)
  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal()
  }, [])

  return (
    <dialog ref={dialog} aria-labelledby="question" onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()}>
      <div className="dialog">
        <h2 id="question">{title}</h2>
        <p>{text}</p>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            Keep it
          </button>
          <button type="button" className="btn red" onClick={onConfirm}>
            {action}
          </button>
        </div>
      </div>
    </dialog>
  )
}
