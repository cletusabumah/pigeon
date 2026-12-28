import { useState } from 'react'
import Icon from './Icon'
import Logo from './Logo'

/** The page to sign in or to create an account. `fields` lists [key, label, icon, options]. */
export default function AuthCard({ title, fields, action, busyAction, onSubmit, children }) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map(([key]) => [key, ''])))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await onSubmit(values)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth">
      <Logo />
      <div className="panel auth-card">
        <h1>{title}</h1>
        <form onSubmit={submit}>
          {error && (
            <p className="note bad" role="alert">
              <Icon name="alert" size={18} /> {error}
            </p>
          )}
          {fields.map(([key, label, icon, options]) => (
            <label key={key} className="field-with-icon">
              <span className="sr-only">{label}</span>
              <Icon name={icon} />
              <input placeholder={label} value={values[key]} onChange={(e) => setValues({ ...values, [key]: e.target.value })} required {...options} />
            </label>
          ))}
          <button type="submit" className="btn green wide" disabled={busy}>
            {busy ? busyAction : action}
          </button>
        </form>
        <p className="auth-switch">{children}</p>
      </div>
    </main>
  )
}
