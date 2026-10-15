import { useState } from 'react'
import PasswordInput from '../components/PasswordInput'
import type { FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { api, getErrorMessage } from '../api'
import AuthLayout, { AuthAlert, authButtonClass, authInputClass, authLabelClass } from '../components/AuthLayout'

function ResetPassword() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [formError, setFormError] = useState('')

  const reset = useMutation({
    mutationFn: async (data: { token: string; password: string }) => {
      const res = await api.post('/auth/reset-password', data)
      return res.data as { message: string }
    },
    onSuccess: (data) => navigate('/login', { replace: true, state: { notice: data.message } }),
  })

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    setFormError('')

    if (password !== confirmPassword) {
      setFormError('Passwords do not match')
      return
    }

    reset.mutate({ token, password })
  }

  const error = formError || (reset.isError ? getErrorMessage(reset.error) : '')

  return (
    <AuthLayout
      title="Choose a new password"
      footer={
        <>
          Link not working?{' '}
          <Link to="/forgot-password" className="font-semibold text-[#2a78d6] hover:underline">
            Request a new one
          </Link>
        </>
      }
    >
      {!token ? (
        <AuthAlert message="This reset link is missing its token. Open the link from your email again, or request a new one." />
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          {error && <AuthAlert message={error} />}

          <div>
            <label htmlFor="password" className={authLabelClass}>New password</label>
            <PasswordInput
              id="password"
              autoComplete="new-password"
              placeholder="At least 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
              autoFocus
              className={authInputClass}
            />
          </div>

          <div>
            <label htmlFor="confirmPassword" className={authLabelClass}>Confirm new password</label>
            <PasswordInput
              id="confirmPassword"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              className={authInputClass}
            />
          </div>

          <button type="submit" disabled={reset.isPending} className={authButtonClass}>
            {reset.isPending ? 'Saving...' : 'Reset password'}
          </button>
        </form>
      )}
    </AuthLayout>
  )
}

export default ResetPassword
