import { useState } from 'react'
import PasswordInput from '../components/PasswordInput'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { LockOutlined, MailOutlined, SafetyOutlined, UserOutlined } from '@ant-design/icons'
import { api, getErrorMessage } from '../api'
import AuthLayout, { AuthAlert, FieldIcon, authButtonClass, authInputClass, authLabelClass } from '../components/AuthLayout'

function Register() {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [formError, setFormError] = useState('')

  const register = useMutation({
    mutationFn: (data: { name: string; email: string; password: string }) =>
      api.post('/auth/register', data),
    onSuccess: () => navigate('/login'),
  })

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    setFormError('')

    if (password !== confirmPassword) {
      setFormError('Passwords do not match')
      return
    }

    register.mutate({ name, email, password })
  }

  const error = formError || (register.isError ? getErrorMessage(register.error) : '')

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Start planning your money in under a minute."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-[#2a78d6] hover:underline">
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && <AuthAlert message={error} />}

        <div>
          <label htmlFor="name" className={authLabelClass}>Name</label>
          <div className="relative">
            <FieldIcon><UserOutlined /></FieldIcon>
            <input
              id="name"
              type="text"
              autoComplete="name"
              placeholder="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
              className={authInputClass}
            />
          </div>
        </div>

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
              autoComplete="new-password"
              placeholder="At least 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
              className={authInputClass}
            />
          </div>
        </div>

        <div>
          <label htmlFor="confirmPassword" className={authLabelClass}>Confirm password</label>
          <div className="relative">
            <FieldIcon><SafetyOutlined /></FieldIcon>
            <PasswordInput
              id="confirmPassword"
              autoComplete="new-password"
              placeholder="Repeat your password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              className={authInputClass}
            />
          </div>
        </div>

        <button type="submit" disabled={register.isPending} className={authButtonClass}>
          {register.isPending ? 'Creating account...' : 'Create account'}
        </button>
      </form>
    </AuthLayout>
  )
}

export default Register
