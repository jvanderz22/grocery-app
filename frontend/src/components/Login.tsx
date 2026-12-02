import { useEffect, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../api'
import { auth, type Session } from '../auth'
import { AuthCard, ErrorText, Field, primaryButton } from './ui'

interface Status {
  needs_setup: boolean
  setup_code_required: boolean
}

/**
 * Sign-in, or first-time setup while no accounts exist. Setup creates the first
 * account and needs the setup code (the APP_PASSWORD Fly secret); everyone
 * after that joins through an invite link.
 */
export function Login() {
  const [status, setStatus] = useState<Status | null>(null)

  useEffect(() => {
    api<Status>('/api/auth/status')
      .then(setStatus)
      .catch(() => setStatus({ needs_setup: false, setup_code_required: false })) // offline: plain sign-in
  }, [])

  if (!status) return <AuthCard title="Grocery List">{null}</AuthCard>
  return status.needs_setup ? <Setup codeRequired={status.setup_code_required} /> : <SignIn />
}

function useSubmit(run: () => Promise<Session>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(ev: FormEvent) {
    ev.preventDefault()
    setBusy(true)
    setError(null)
    try {
      auth.login(await run())
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }
  return { busy, error, submit }
}

function SignIn() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, submit } = useSubmit(() =>
    api<Session>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  )

  return (
    <AuthCard title="Grocery List">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field
          label="Username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          autoFocus
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <ErrorText>{error}</ErrorText>
        <button type="submit" disabled={busy || !username || !password} className={primaryButton}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <p className="text-center text-xs text-neutral-500">
          New here? Ask someone on the list for an invite link.
        </p>
      </form>
    </AuthCard>
  )
}

function Setup({ codeRequired }: { codeRequired: boolean }) {
  const [code, setCode] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, submit } = useSubmit(() =>
    api<Session>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ setup_code: code, username, password }),
    }),
  )

  return (
    <AuthCard title="Welcome" subtitle="Create the first account. You can invite others after.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        {codeRequired && (
          <Field
            label="Setup code"
            hint="The APP_PASSWORD you deployed with."
            type="password"
            autoComplete="off"
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        )}
        <NewAccountFields
          username={username}
          password={password}
          setUsername={setUsername}
          setPassword={setPassword}
          autoFocus={!codeRequired}
        />
        <ErrorText>{error}</ErrorText>
        <button
          type="submit"
          disabled={busy || !username || password.length < 8 || (codeRequired && !code)}
          className={primaryButton}
        >
          {busy ? 'Creating…' : 'Create account'}
        </button>
      </form>
    </AuthCard>
  )
}

export function NewAccountFields(props: {
  username: string
  password: string
  setUsername: (v: string) => void
  setPassword: (v: string) => void
  autoFocus?: boolean
}) {
  return (
    <>
      <Field
        label="Username"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        maxLength={40}
        autoFocus={props.autoFocus}
        value={props.username}
        onChange={(e) => props.setUsername(e.target.value)}
      />
      <Field
        label="Password"
        hint="At least 8 characters."
        name="new-password"
        type="password"
        autoComplete="new-password"
        value={props.password}
        onChange={(e) => props.setPassword(e.target.value)}
      />
    </>
  )
}
