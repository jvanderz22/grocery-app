import { useEffect, useState } from 'react'
import { syncNow, type Snapshot } from '../store'

/** Syncs and pending edits shorter than this keep the quiet dot, so the header doesn't flicker. */
const SHOW_BUSY_AFTER_MS = 2000

/** Small status pill: offline / pending count / syncing / synced. Tap to sync now. */
export function SyncBadge({ s }: { s: Snapshot }) {
  // Background polls and the sync after each edit usually finish in well under
  // a second. Only say "Syncing…" / "N pending" when one is taking a while.
  const busy = s.syncing || s.pending > 0
  const slow = useStillTrueAfter(busy, SHOW_BUSY_AFTER_MS)

  let dot = 'bg-green-500'
  let label: string | null = null // null: all good, just the dot
  if (s.connection === 'offline') {
    dot = 'bg-neutral-400'
    label = s.pending ? `Offline · ${s.pending} pending` : 'Offline'
  } else if (s.error) {
    dot = 'bg-red-500'
    label = 'Sync error'
  } else if (busy && slow) {
    dot = s.syncing ? 'bg-amber-400 animate-pulse' : 'bg-amber-400'
    label = s.pending ? `${s.pending} pending` : 'Syncing…'
  } else if (!s.lastSyncedAt) {
    dot = 'bg-neutral-400' // not confirmed yet; a slow first sync shows "Syncing…" above
  }

  // All good: just a dot, to leave the header room. Anything else spells it out.
  const quiet = label === null
  const status = label ?? (s.lastSyncedAt ? 'Synced' : 'Connecting…')
  return (
    <button
      type="button"
      onClick={() => void syncNow()}
      aria-label={`${status}. Sync now`}
      title={s.error ?? (s.lastSyncedAt ? `Last synced ${new Date(s.lastSyncedAt).toLocaleTimeString()}` : '')}
      className={`flex h-8 items-center gap-1.5 rounded-full text-xs text-neutral-600 dark:text-neutral-400 ${
        quiet ? 'w-8 justify-center' : 'border border-neutral-200 px-2.5 dark:border-neutral-800'
      }`}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      {label}
    </button>
  )
}

/** True once `on` has stayed true for `ms`; false again as soon as it turns false. */
function useStillTrueAfter(on: boolean, ms: number): boolean {
  const [late, setLate] = useState(false)
  useEffect(() => {
    setLate(false)
    if (!on) return
    const t = window.setTimeout(() => setLate(true), ms)
    return () => window.clearTimeout(t)
  }, [on, ms])
  return on && late
}
