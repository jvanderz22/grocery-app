import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../api'
import { auth, type User } from '../auth'
import { ErrorText, Field, inputClass, primaryButton, quietButton } from './ui'

type View = 'menu' | 'invite' | 'password'

/** Header button with the username; opens a sheet with invite / password / sign out. */
export function AccountMenu({ user }: { user: User }) {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<View>('menu')
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (open) dialog.current?.showModal()
    else dialog.current?.close()
  }, [open])

  const close = () => {
    setOpen(false)
    setView('menu')
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Account"
        className="grid h-8 w-8 place-items-center rounded-full bg-green-600 text-sm font-semibold text-white uppercase"
      >
        {user.username[0]}
      </button>
      <dialog
        ref={dialog}
        onClose={close}
        onClick={(e) => e.target === dialog.current && close()} // tap backdrop to close
        className="m-auto w-[min(22rem,calc(100vw-2rem))] rounded-2xl bg-white p-0 text-neutral-900 shadow-xl backdrop:bg-black/40 dark:bg-neutral-900 dark:text-neutral-100"
      >
        <div className="flex flex-col gap-4 p-5">
          {view === 'menu' && <Menu user={user} go={setView} close={close} />}
          {view === 'invite' && <Invite back={() => setView('menu')} />}
          {view === 'password' && <ChangePassword back={() => setView('menu')} />}
        </div>
      </dialog>
    </>
  )
}

function Menu({ user, go, close }: { user: User; go: (v: View) => void; close: () => void }) {
  async function signOut() {
    // Best effort: revoke the session server-side, but sign out locally regardless
    // (offline, or the session is already gone).
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {})
    close()
    auth.logout()
  }
  const row = 'w-full rounded-lg px-3 py-2.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800'
  return (
    <>
      <p className="text-sm text-neutral-500">
        Signed in as <span className="font-medium text-neutral-900 dark:text-neutral-100">{user.username}</span>
      </p>
      <div className="-mx-2 flex flex-col">
        <button type="button" className={row} onClick={() => go('invite')}>
          Invite someone
        </button>
        <button type="button" className={row} onClick={() => go('password')}>
          Change password
        </button>
        <button type="button" className={`${row} text-red-600 dark:text-red-400`} onClick={signOut}>
          Sign out
        </button>
      </div>
      <button type="button" className={`${quietButton} self-end`} onClick={close}>
        Close
      </button>
    </>
  )
}

function Invite({ back }: { back: () => void }) {
  const [link, setLink] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  async function create() {
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ token: string }>('/api/invites', { method: 'POST' })
      setLink(`${location.origin}/invite/${r.token}`)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function share() {
    if (!link) return
    if (navigator.share) {
      await navigator.share({ title: 'Join our grocery list', url: link }).catch(() => {})
    } else {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    }
  }

  return (
    <>
      <h2 className="text-lg font-semibold">Invite someone</h2>
      <p className="text-sm text-neutral-500">
        They'll pick their own username and password. The link works once and expires in 7 days.
      </p>
      {link ? (
        <>
          <input readOnly value={link} onFocus={(e) => e.target.select()} className={`${inputClass} w-full text-sm`} />
          <button type="button" onClick={share} className={primaryButton}>
            {'share' in navigator ? 'Share link' : copied ? 'Copied ✓' : 'Copy link'}
          </button>
        </>
      ) : (
        <button type="button" onClick={create} disabled={busy} className={primaryButton}>
          {busy ? 'Creating…' : 'Create invite link'}
        </button>
      )}
      <ErrorText>{error}</ErrorText>
      <button type="button" className={`${quietButton} self-start`} onClick={back}>
        ← Back
      </button>
    </>
  )
}

function ChangePassword({ back }: { back: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  async function submit(ev: FormEvent) {
    ev.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ current_password: current, new_password: next }),
      })
      setDone(true)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h2 className="text-lg font-semibold">Change password</h2>
      {done ? (
        <p className="text-sm">Password changed. Your other devices have been signed out.</p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field
            label="Current password"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
          <Field
            label="New password"
            hint="At least 8 characters. Signs out your other devices."
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
          <ErrorText>{error}</ErrorText>
          <button type="submit" disabled={busy || !current || next.length < 8} className={primaryButton}>
            {busy ? 'Saving…' : 'Change password'}
          </button>
        </form>
      )}
      <button type="button" className={`${quietButton} self-start`} onClick={back}>
        ← Back
      </button>
    </>
  )
}
