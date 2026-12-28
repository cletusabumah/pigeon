import { Link, Navigate } from 'react-router-dom'
import AuthCard from '../components/AuthCard'
import { useAuth } from '../context/AuthContext'

const FIELDS = [
  ['name', 'Name', 'profile', { type: 'text', autoComplete: 'name' }],
  ['email', 'Email', 'mail', { type: 'email', autoComplete: 'email' }],
  ['password', 'Password (at least 8 characters)', 'lock', { type: 'password', autoComplete: 'new-password', minLength: 8 }],
]

export default function RegisterPage() {
  const { register, isAuthenticated } = useAuth()
  if (isAuthenticated) return <Navigate to="/" replace />

  return (
    <AuthCard
      title="Create your account"
      fields={FIELDS}
      action="Create account"
      busyAction="Creating account…"
      onSubmit={({ name, email, password }) => register(name, email, password)}
    >
      Already have an account? <Link to="/login">Sign in</Link>
    </AuthCard>
  )
}
