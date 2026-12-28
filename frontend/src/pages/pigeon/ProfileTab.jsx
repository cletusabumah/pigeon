import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon'
import Results from '../../components/Results'
import ScanCodeField from '../../components/ScanCodeField'
import { ON_PAGES, USES_SCAN_SERVICE } from '../../config'
import { useAuth } from '../../context/AuthContext'
import { usePigeon } from '../../context/PigeonContext'

function PlayerForm() {
  const { profile, saveProfile } = usePigeon()
  const [edits, setEdits] = useState({}) // only what was typed here: another tab may have saved the rest
  const next = { ...profile, ...edits }
  const changed = Object.keys(next).some((key) => next[key] !== profile[key])
  const field = (key, label, options) => (
    <label className="field">
      <span>{label}</span>
      <input type="text" value={next[key]} onChange={(e) => setEdits({ ...edits, [key]: e.target.value })} {...options} />
    </label>
  )
  const rating = { inputMode: 'numeric' }

  return (
    <form
      className="panel"
      onSubmit={(e) => {
        e.preventDefault()
        saveProfile(Object.fromEntries(Object.entries(next).map(([key, text]) => [key, text.trim()])))
        setEdits({})
        window.scrollTo({ top: 0, behavior: 'smooth' }) // on a phone, the results are above the form
      }}
    >
      <div className="panel-head">
        <h2>Player</h2>
      </div>
      <div className="panel-body player-form">
        <div className="whole-row">
          {field('name', 'Name', { autoComplete: 'name' })}
          <p className="dim">Write it the way it is on your scoresheets. Pigeon looks for it as White or Black to work out your results.</p>
        </div>
        {field('fide_id', 'FIDE ID', rating)}
        {field('fide_rating', 'FIDE rating', rating)}
        {field('chesscom', 'Chess.com username', { autoCapitalize: 'none' })}
        {field('chesscom_rating', 'Chess.com rating', rating)}
        {field('lichess', 'Lichess username', { autoCapitalize: 'none' })}
        {field('lichess_rating', 'Lichess rating', rating)}
        <button type="submit" className="btn green whole-row" disabled={!changed}>
          Save profile
        </button>
      </div>
    </form>
  )
}

function Account() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Account</h2>
      </div>
      <div className="panel-body account">
        <span className="avatar" aria-hidden="true">
          {(user?.name || user?.email || '?')[0].toUpperCase()}
        </span>
        <div>
          <strong>{user?.name}</strong>
          <p className="dim">{user?.email}</p>
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => {
            logout()
            navigate('/login')
          }}
        >
          <Icon name="signOut" /> Sign out
        </button>
      </div>
    </section>
  )
}

function Connection() {
  const { backendOnline, checkBackend } = usePigeon()
  const [kind, text] = {
    true: ['good', 'Connected'],
    false: ['bad', 'The server cannot be reached'],
    null: ['', 'Checking…'],
  }[backendOnline]
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Pigeon server</h2>
        <button type="button" className="text-btn" onClick={checkBackend}>
          <Icon name="turn" size={16} /> Check again
        </button>
      </div>
      <div className="panel-body">
        <p className={`note ${kind}`} role="status">
          {backendOnline === null ? <span className="spinner" /> : <Icon name={backendOnline ? 'check' : 'alert'} size={18} />}
          {text}
        </p>
        <p className="dim">It checks your games and keeps them for all your devices.</p>
      </div>
    </section>
  )
}

export default function ProfileTab() {
  return (
    <>
      <h1 className="page-title">
        <Icon name="profile" size={30} /> Profile
      </h1>
      <div className="columns profile">
        <Results />
        <div className="side player-side">
          <PlayerForm />
          <p className="credits">
            <a href={`${import.meta.env.BASE_URL}third-party.txt`}>Open-source work that Pigeon uses</a>
          </p>
        </div>
        <div className="side">
          {!ON_PAGES && <Account />}
          {!ON_PAGES && <Connection />}
          {USES_SCAN_SERVICE && (
            <section className="panel panel-body">
              <ScanCodeField />
            </section>
          )}
        </div>
      </div>
    </>
  )
}
