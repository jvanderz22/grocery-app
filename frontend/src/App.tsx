import { useEffect, useState, useSyncExternalStore } from 'react'
import { useUser } from './auth'
import { AccountMenu } from './components/AccountMenu'
import { AcceptInvite } from './components/AcceptInvite'
import { ListView } from './components/ListView'
import { Login } from './components/Login'
import { RecipesView } from './components/RecipesView'
import { SettingsView } from './components/SettingsView'
import { availableAt } from './model'
import { setPref, usePrefs } from './prefs'
import { startSync, useData } from './store'
import { SyncBadge } from './components/SyncBadge'
import { StoreDot } from './components/ui'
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

/** Switch tabs. The list's hash is empty: "#" would leave a bare hash in the URL, so drop it instead. */
function navigate(hash: string) {
  if (hash) {
    window.location.hash = hash
    return
  }
  history.pushState(null, '', window.location.pathname)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

function Shell() {
  const hash = useHash()
  const tab = TABS.find((t) => t.hash === hash) ?? TABS[0]
  const View = tab.view

  useEffect(() => startSync(), [])

  return (
    <div className="lg:flex">
      <SideRail tab={tab} />
      <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col pb-[calc(var(--tabbar)+var(--addbar))] lg:mx-0 lg:max-w-none lg:min-w-0 lg:flex-1">
        <View />
      </main>
      <ToastBar />
      <nav
        data-tabbar
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <div className="mx-auto flex h-14 max-w-xl">
          {TABS.map((t) => {
            const on = t === tab
            return (
              <a
                key={t.label}
                href={t.hash || '#'}
                onClick={(e) => {
                  e.preventDefault()
                  navigate(t.hash)
                }}
                aria-current={on ? 'page' : undefined}
                className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                  on ? 'text-accent' : 'text-muted'
                }`}
              >
                <span className={`grid h-7 w-14 place-items-center rounded-full ${on ? 'bg-accent/10' : ''}`}>
                  <t.icon />
                </span>
                {t.label}
              </a>
            )
          })}
        </div>
      </nav>
    </div>
  )
}

/**
 * Wide screens: navigation, the store toggle (with what's left at each),
 * sync status and the account, in a rail down the left instead of the tab bar.
 */
function SideRail({ tab }: { tab: (typeof TABS)[number] }) {
  const s = useData()
  const prefs = usePrefs()
  const user = useUser()
  const storeId = prefs.storeId && s.store.has(prefs.storeId) ? prefs.storeId : null
  // What's left to buy, counted like the list's own "N left" (not the "check at home" items).
  const left = (id: string | null) =>
    s.items.filter((i) => !i.checked && !i.needs_check && availableAt(i, id, s.store)).length
  const stores = [
    { id: null, name: 'All stores', color: undefined },
    ...s.stores.map((st) => ({ id: st.id, name: st.name, color: s.storeColor.get(st.id) })),
  ]

  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line px-3 pt-5 pb-4 lg:flex">
      <div className="px-3 pb-6 font-condensed text-2xl font-semibold">Groceries</div>
      <nav aria-label="Sections" className="flex flex-col gap-0.5">
        {TABS.map((t) => {
          const on = t === tab
          return (
            <a
              key={t.label}
              href={t.hash || '#'}
              onClick={(e) => {
                e.preventDefault()
                navigate(t.hash)
              }}
              aria-current={on ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 font-medium ${
                on ? 'bg-hover text-ink' : 'text-muted hover:bg-hover hover:text-ink'
              }`}
            >
              <t.icon />
              {t.label}
            </a>
          )
        })}
      </nav>

      {s.stores.length > 0 && (
        <div className="mt-8">
          <h2 className="px-3 pb-1 text-sm font-semibold text-muted">Stores</h2>
          <div role="radiogroup" aria-label="Show the list for" className="flex flex-col gap-0.5">
            {stores.map((st) => {
              const on = st.id === storeId
              return (
                <button
                  key={st.id ?? 'all'}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  data-store-color={st.color}
                  onClick={() => {
                    setPref('storeId', st.id)
                    if (tab.hash) navigate('')
                  }}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2 text-left ${
                    on ? 'bg-surface font-medium text-ink shadow-sm' : 'text-muted hover:bg-hover hover:text-ink'
                  }`}
                >
                  {st.color ? <StoreDot className="h-2.5 w-2.5" /> : <span className="w-2.5" />}
                  <span className="min-w-0 flex-1 truncate">{st.name}</span>
                  <span className="text-sm text-muted tabular-nums">{left(st.id)}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="mt-auto flex items-center gap-2.5 px-1">
        {user && <AccountMenu user={user} />}
        <span className="min-w-0 flex-1 truncate text-sm text-muted">{user?.username}</span>
        <SyncBadge s={s} />
      </div>
    </aside>
  )
}

/** Transient message above the tab bar, e.g. "Removed Milk · Undo". */
function ToastBar() {
  const toast = useToast()
  if (!toast) return null
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-[calc(var(--tabbar)+var(--addbar)+0.75rem)] z-30 flex justify-center px-4"
    >
      <div
        key={toast.id}
        className="flex w-full max-w-md items-center gap-3 rounded-xl bg-ink py-2 pr-2 pl-4 text-sm text-paper shadow-lg"
      >
        <span className="min-w-0 flex-1 truncate">{toast.message}</span>
        {toast.undo && (
          <button
            type="button"
            onClick={() => {
              toast.undo!()
              dismissToast()
            }}
            className="rounded-lg px-3 py-2 font-semibold text-paper underline-offset-4 hover:underline"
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
