import { useState } from 'react'
import PasswordInput from '../components/PasswordInput'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { LockOutlined, MailOutlined } from '@ant-design/icons'
import { api, getErrorMessage } from '../api'
import AuthLayout, { AuthAlert, FieldIcon, authButtonClass, authInputClass, authLabelClass } from '../components/AuthLayout'

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const navigate = useNavigate()

  const login = useMutation({
    mutationFn: async (credentials: { email: string; password: string }) => {
      const { data } = await api.post('/auth/login', credentials)
      return data
    },
    onSuccess: (data) => {
      localStorage.setItem('token', data.token)
      localStorage.setItem('user', JSON.stringify(data.user))
      navigate('/dashboard')
    },
  })

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    login.mutate({ email, password })
  }

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Log in to see your budgets, bills and goals."
      footer={
        <>
          Don't have an account?{' '}
          <Link to="/register" className="font-semibold text-[#2a78d6] hover:underline">
            Create one
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {login.isError && <AuthAlert message={getErrorMessage(login.error)} />}

        <div>
          <label htmlFor="email" className={authLabelClass}>Email</label>
          <div className="relative">
            <FieldIcon><MailOutlined /></FieldIcon>
            <input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
              className={authInputClass}
            />
          </div>
        </div>

        <div>
          <label htmlFor="password" className={authLabelClass}>Password</label>
          <div className="relative">
            <FieldIcon><LockOutlined /></FieldIcon>
            <PasswordInput
              id="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className={authInputClass}
            />
          </div>
        </div>

        <button type="submit" disabled={login.isPending} className={authButtonClass}>
          {login.isPending ? 'Logging in...' : 'Log in'}
        </button>
      </form>
    </AuthLayout>
  )
}

export default Login
