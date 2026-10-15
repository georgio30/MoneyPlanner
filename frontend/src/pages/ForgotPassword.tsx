import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { api, getErrorMessage } from '../api'
import AuthLayout, { AuthAlert, AuthNotice, authButtonClass, authInputClass, authLabelClass } from '../components/AuthLayout'

function ForgotPassword() {
  const [email, setEmail] = useState('')

  const request = useMutation({
    mutationFn: async (data: { email: string }) => {
      const res = await api.post('/auth/forgot-password', data)
      return res.data as { message: string }
    },
  })

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    request.mutate({ email })
  }

  return (
    <AuthLayout
      title="Forgot your password?"
      footer={
        <>
          Remembered it?{' '}
          <Link to="/login" className="font-semibold text-[#2a78d6] hover:underline">
            Back to log in
          </Link>
        </>
      }
    >
      {request.isSuccess ? (
        <div className="space-y-5">
          <AuthNotice message={request.data.message} />
          <p className="text-sm text-slate-600">
            Check your inbox for <span className="font-medium text-slate-900">{email}</span>. The link expires in 30
            minutes.
          </p>
          <button type="button" onClick={() => request.reset()} className={authButtonClass}>
            Send another link
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          <p className="text-sm text-slate-600">Enter your email and we'll send you a link to reset your password.</p>

          {request.isError && <AuthAlert message={getErrorMessage(request.error)} />}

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

          <button type="submit" disabled={request.isPending} className={authButtonClass}>
            {request.isPending ? 'Sending...' : 'Send reset link'}
          </button>
        </form>
      )}
    </AuthLayout>
  )
}

export default ForgotPassword
