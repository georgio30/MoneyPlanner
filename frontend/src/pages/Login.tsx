import { useEffect, useState } from 'react'
import PasswordInput from '../components/PasswordInput'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { api, getErrorMessage } from '../api'
import { clearLogoutReason, getLogoutReason, saveSession } from '../session'
import AuthLayout, { AuthAlert, AuthNotice, authButtonClass, authInputClass, authLabelClass } from '../components/AuthLayout'

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const navigate = useNavigate()
  // Left by the reset-password page, or by an expired / idle / revoked session.
  const state = useLocation().state as { notice?: string } | null
  const [notice] = useState(() => state?.notice ?? getLogoutReason())
  useEffect(clearLogoutReason, [])

  const login = useMutation({
    mutationFn: async (credentials: { email: string; password: string }) => {
      const { data } = await api.post('/auth/login', credentials)
      return data
    },
    onSuccess: (data) => {
      saveSession(data.token, data.user)
      navigate('/dashboard')
    },
  })

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    login.mutate({ email, password })
  }

  return (
    <AuthLayout
      title="Log in to Money Planner"
      footer={
        <>
          Don't have an account?{' '}
          <Link to="/register" className="font-semibold text-[#2a78d6] hover:underline">
            Register
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {notice && !login.isError && <AuthNotice message={notice} />}
        {login.isError && <AuthAlert message={getErrorMessage(login.error)} />}

        <div>
          <label htmlFor="email" className={authLabelClass}>Email</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
            className={authInputClass}
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="password" className="text-sm font-medium text-slate-700">Password</label>
            <Link to="/forgot-password" className="text-sm font-medium text-[#2a78d6] hover:underline">
              Forgot password?
            </Link>
          </div>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            className={authInputClass}
          />
        </div>

        <button type="submit" disabled={login.isPending} className={authButtonClass}>
          {login.isPending ? 'Logging in...' : 'Log in'}
        </button>
      </form>
    </AuthLayout>
  )
}

export default Login
