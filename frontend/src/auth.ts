import { useSyncExternalStore } from 'react'

const STORAGE_KEY = 'grocery-list:session'

export interface User {
  id: number
  username: string
}

export interface Session {
  token: string
  user: User
}

/**
 * The session token persists in localStorage until sign-out, so the app never
 * asks again on a device that keeps being used (the server slides the session
 * forward as the app syncs) and opens offline. Only a 401 from the server
 * (signed out elsewhere, password changed, a year unused) clears it; being
 * offline never does. Sign-in / sign-out propagate to other tabs via the
 * storage event, like ootp-dev's core/auth.ts.
 *
 * An installed iOS home-screen app has its own storage, separate from Safari,
 * so it asks to sign in once on its own.
 */
let session: Session | null = read()
const listeners = new Set<() => void>()

function emit() {
  for (const fn of listeners) fn()
}

function setSession(next: Session | null) {
  session = next
  write(next)
  emit()
}

export const auth = {
  header: () => (session ? `Bearer ${session.token}` : null),
  user: () => session?.user ?? null,
  login: (s: Session) => setSession(s),
  logout: () => {
    if (session) setSession(null)
  },
  subscribe(fn: () => void) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}

window.addEventListener('storage', (ev) => {
  if (ev.key !== STORAGE_KEY && ev.key !== null) return
  const next = read()
  if (next?.token === session?.token) return
  session = next
  emit()
})

export function useUser(): User | null {
  return useSyncExternalStore(auth.subscribe, () => session?.user ?? null)
}

function read(): Session | null {
  try {
    localStorage.removeItem('grocery-list:auth') // pre-accounts shared-password header
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Session
    return parsed?.token && parsed.user ? parsed : null
  } catch {
    return null
  }
}

function write(value: Session | null) {
  try {
    if (value) localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // storage blocked (private mode etc.): the in-memory session still works for this tab
  }
}
