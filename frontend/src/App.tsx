import { useEffect, useState, useSyncExternalStore } from 'react'
import { useUser } from './auth'
import { AcceptInvite } from './components/AcceptInvite'
import { ListView } from './components/ListView'
import { Login } from './components/Login'
import { RecipesView } from './components/RecipesView'
import { SettingsView } from './components/SettingsView'
import { startSync } from './store'
import { dismissToast, useToast } from './toast'

export function App() {
  const user = useUser()
  // /invite/<token> is the only path-based screen. It comes before the sign-in
  // check: AcceptInvite handles the already-signed-in case itself.
  const [path, setPath] = useState(location.pathname)
  const invite = path.match(/^\/invite\/([^/]+)\/?$/)

  if (invite) {
    const done = () => {
      history.replaceState(null, '', '/')
      setPath('/')
    }
    return <AcceptInvite token={decodeURIComponent(invite[1])} onDone={done} />
  }
  return user ? <Shell /> : <Login />
}

const TABS = [
  { hash: '', label: 'List', view: ListView, icon: ListIcon },
  { hash: '#recipes', label: 'Recipes', view: RecipesView, icon: BookIcon },
  { hash: '#settings', label: 'Settings', view: SettingsView, icon: GearIcon },
] as const

/** Tabs live in the URL hash so the back button and a refresh keep your place. */
function useHash() {
  return useSyncExternalStore(
    (fn) => {
      window.addEventListener('hashchange', fn)
      return () => window.removeEventListener('hashchange', fn)
    },
    () => window.location.hash,
  )
}

function Shell() {
  const hash = useHash()
  const tab = TABS.find((t) => t.hash === hash) ?? TABS[0]
  const View = tab.view

  useEffect(() => startSync(), [])

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col pb-[var(--tabbar)]">
      <View />
      <ToastBar />
      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-neutral-200 bg-neutral-50/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/95">
        <div className="mx-auto flex h-14 max-w-xl">
          {TABS.map((t) => {
            const on = t === tab
            return (
              <a
                key={t.label}
                href={t.hash || '#'}
                onClick={(e) => {
                  if (t.hash) return
                  // "#" would leave a bare hash in the URL; drop it entirely instead.
                  e.preventDefault()
                  history.pushState(null, '', window.location.pathname)
                  window.dispatchEvent(new HashChangeEvent('hashchange'))
                }}
                aria-current={on ? 'page' : undefined}
                className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                  on ? 'text-green-700 dark:text-green-400' : 'text-neutral-500'
                }`}
              >
                <span className={`grid h-7 w-14 place-items-center rounded-full ${on ? 'bg-green-600/10' : ''}`}>
                  <t.icon />
                </span>
                {t.label}
              </a>
            )
          })}
        </div>
      </nav>
    </main>
  )
}

/** Transient message above the tab bar, e.g. "Removed Milk · Undo". */
function ToastBar() {
  const toast = useToast()
  if (!toast) return null
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-[calc(var(--tabbar)+0.75rem)] z-30 flex justify-center px-4"
    >
      <div
        key={toast.id}
        className="flex w-full max-w-md items-center gap-3 rounded-xl bg-neutral-900 py-2 pr-2 pl-4 text-sm text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900"
      >
        <span className="min-w-0 flex-1 truncate">{toast.message}</span>
        {toast.undo && (
          <button
            type="button"
            onClick={() => {
              toast.undo!()
              dismissToast()
            }}
            className="rounded-lg px-3 py-2 font-semibold text-green-400 dark:text-green-700"
          >
            Undo
          </button>
        )}
      </div>
    </div>
  )
}

const navIcon = 'h-5 w-5'

function ListIcon() {
  return (
    <svg viewBox="0 0 24 24" className={navIcon} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M9 6h11M9 12h11M9 18h11" strokeLinecap="round" />
      <path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function BookIcon() {
  return (
    <svg viewBox="0 0 24 24" className={navIcon} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M5 4.5A1.5 1.5 0 016.5 3H19v15H6.5A1.5 1.5 0 005 19.5v-15z" strokeLinejoin="round" />
      <path d="M5 19.5A1.5 1.5 0 006.5 21H19M9 7.5h6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" className={navIcon} fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="3" />
      <path
        d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"
        strokeLinejoin="round"
      />
    </svg>
  )
}
