import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, errorMessage } from '../api'
import { auth, useUser, type Session } from '../auth'
import { NewAccountFields } from './Login'
import { AuthCard, ErrorText, primaryButton, quietButton } from './ui'

type Preview = { state: 'loading' } | { state: 'ok'; invitedBy: string | null } | { state: 'bad'; message: string }

/** /invite/<token>: pick a username and password, then you're in. */
export function AcceptInvite({ token, onDone }: { token: string; onDone: () => void }) {
  const user = useUser()
  const [preview, setPreview] = useState<Preview>({ state: 'loading' })
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<{ invited_by: string | null }>(`/api/invites/${encodeURIComponent(token)}`)
      .then((r) => setPreview({ state: 'ok', invitedBy: r.invited_by }))
      .catch((e) =>
        setPreview({
          state: 'bad',
          message: e instanceof ApiError && e.status === 404 ? e.message : errorMessage(e),
        }),
      )
  }, [token])

  async function submit(ev: FormEvent) {
    ev.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const session = await api<Session>(`/api/invites/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      })
      onDone()
      auth.login(session)
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  if (user) {
    return (
      <AuthCard title="You're already signed in" subtitle={`as ${user.username}`}>
        <button type="button" onClick={onDone} className={primaryButton}>
          Go to the list
        </button>
        <p className="text-center text-xs text-neutral-500">
          To accept this invite as someone else, sign out first, then open the link again.
        </p>
      </AuthCard>
    )
  }

  if (preview.state === 'loading') return <AuthCard title="Grocery List">{null}</AuthCard>

  if (preview.state === 'bad') {
    return (
      <AuthCard title="Can't use this invite" subtitle={preview.message}>
        <button type="button" onClick={onDone} className={quietButton}>
          Go to sign in
        </button>
      </AuthCard>
    )
  }

  return (
    <AuthCard
      title="Join the grocery list"
      subtitle={preview.invitedBy ? `${preview.invitedBy} invited you.` : 'You were invited.'}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <NewAccountFields
          username={username}
          password={password}
          setUsername={setUsername}
          setPassword={setPassword}
          autoFocus
        />
        <ErrorText>{error}</ErrorText>
        <button type="submit" disabled={busy || !username || password.length < 8} className={primaryButton}>
          {busy ? 'Joining…' : 'Create account'}
        </button>
      </form>
    </AuthCard>
  )
}
