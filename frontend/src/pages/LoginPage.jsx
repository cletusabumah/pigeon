import { Link, Navigate } from 'react-router-dom'
import AuthCard from '../components/AuthCard'
import { useAuth } from '../context/AuthContext'

const FIELDS = [
  ['email', 'Email', 'mail', { type: 'email', autoComplete: 'email' }],
  ['password', 'Password', 'lock', { type: 'password', autoComplete: 'current-password' }],
]

export default function LoginPage() {
  const { login, isAuthenticated } = useAuth()
  if (isAuthenticated) return <Navigate to="/" replace />

  return (
    <AuthCard title="Sign in" fields={FIELDS} action="Sign in" busyAction="Signing in…" onSubmit={({ email, password }) => login(email, password)}>
      New here? <Link to="/register">Create an account</Link>
    </AuthCard>
  )
}
