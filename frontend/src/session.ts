import { useEffect } from 'react'

// Client-side session rules. The server enforces the 3-day token lifetime and
// revocation; the browser additionally logs out after inactivity and as soon
// as the token expires, without waiting for the next API call to fail.

export const IDLE_TIMEOUT_MS = 30 * 60 * 1000

const TOKEN_KEY = 'token'
const USER_KEY = 'user'
const ACTIVITY_KEY = 'lastActivity'
const REASON_KEY = 'logoutReason'

export const EXPIRED_MESSAGE = 'Your session has expired. Please log in again.'
export const IDLE_MESSAGE = 'You were logged out after 30 minutes of inactivity.'

export function saveSession(token: string, user?: unknown) {
  localStorage.setItem(TOKEN_KEY, token)
  if (user !== undefined) localStorage.setItem(USER_KEY, JSON.stringify(user))
  markActivity()
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
  localStorage.removeItem(ACTIVITY_KEY)
}

export function markActivity() {
  localStorage.setItem(ACTIVITY_KEY, String(Date.now()))
}

/** Expiry of the stored token in ms, read from its (unverified) payload. */
function tokenExpiresAt(token: string): number | null {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

/** Why the stored session can no longer be used, or null if it's still fine. */
export function sessionProblem(now = Date.now()): string | null {
  const token = localStorage.getItem(TOKEN_KEY)
  if (!token) return 'missing'
  const exp = tokenExpiresAt(token)
  if (exp === null || now >= exp) return EXPIRED_MESSAGE
  const last = Number(localStorage.getItem(ACTIVITY_KEY))
  if (last && now - last >= IDLE_TIMEOUT_MS) return IDLE_MESSAGE
  return null
}

/** Drops the session, leaving `reason` for the login page to show. */
export function expireSession(reason?: string) {
  clearSession()
  if (reason) sessionStorage.setItem(REASON_KEY, reason)
}

/** Ends the session and reloads into the login page, which shows `reason`. */
export function endSession(reason?: string) {
  expireSession(reason)
  if (window.location.pathname !== '/login') window.location.assign('/login')
}

/** The message left by `endSession` for the login page. */
export function getLogoutReason(): string | undefined {
  return sessionStorage.getItem(REASON_KEY) ?? undefined
}

export function clearLogoutReason() {
  sessionStorage.removeItem(REASON_KEY)
}

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'mousemove'] as const

/**
 * Keeps the signed-in app honest: records user activity (shared across tabs
 * through localStorage) and ends the session once it expires or goes idle.
 */
export function useSessionGuard() {
  useEffect(() => {
    let lastWrite = 0
    const onActivity = () => {
      const now = Date.now()
      if (now - lastWrite < 10_000) return
      lastWrite = now
      markActivity()
    }
    const check = () => {
      const problem = sessionProblem()
      if (problem) endSession(problem === 'missing' ? undefined : problem)
    }

    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }))
    window.addEventListener('storage', check)
    document.addEventListener('visibilitychange', check)
    const timer = window.setInterval(check, 15_000)
    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity))
      window.removeEventListener('storage', check)
      document.removeEventListener('visibilitychange', check)
      window.clearInterval(timer)
    }
  }, [])
}
