import { useEffect, useRef, useState } from 'react'
import { syncNow, type Snapshot } from '../store'

/** A problem has to last this long before it shows, so blips (a slow cold start, one dropped request) never do. */
const SHOW_AFTER_MS = 5000
/** Once shown, stay at least this long, so it doesn't blink off the moment things recover. */
const MIN_VISIBLE_MS = 2000

interface Status {
  label: string
  dot: string
  hint: string // spoken and tooltip text
}

/**
 * Sync status, shown only when something needs attention: offline, a failing
 * sync, or edits that haven't reached the server for a while. When all is well
 * (including the background sync every few seconds) it renders nothing.
 * Tap to retry.
 */
export function SyncBadge({ s }: { s: Snapshot }) {
  const shown = useSettled(statusOf(s))
  if (!shown) return null
  return (
    <button
      type="button"
      onClick={() => void syncNow()}
      aria-label={`${shown.hint}. Sync now`}
      title={s.error ?? shown.hint}
      className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line px-2.5 text-xs text-muted hover:bg-hover"
    >
      <span className={`h-2 w-2 rounded-full ${shown.dot}`} />
      {shown.label}
    </button>
  )
}

function statusOf(s: Snapshot): Status | null {
  const waiting = s.pending ? `${s.pending} ${s.pending === 1 ? 'change' : 'changes'} waiting to sync` : ''
  if (s.connection === 'offline')
    return {
      label: s.pending ? `Offline · ${s.pending} waiting` : 'Offline',
      dot: 'bg-faint',
      hint: s.pending ? `Offline. ${waiting}` : 'Offline. Changes will sync when you reconnect',
    }
  if (s.error) return { label: 'Sync failed', dot: 'bg-danger', hint: 'Sync failed' }
  if (s.pending) return { label: 'Syncing…', dot: 'bg-tag', hint: waiting }
  return null
}

/**
 * `status` once a problem has lasted SHOW_AFTER_MS; then it follows `status`
 * (so the text stays current) and lingers MIN_VISIBLE_MS after it clears.
 */
function useSettled(status: Status | null): Status | null {
  const [shown, setShown] = useState<Status | null>(null)
  const shownAt = useRef(0)
  const problem = status !== null
  const latest = useRef(status)
  latest.current = status

  useEffect(() => {
    if (problem) {
      if (shownAt.current) return
      const t = window.setTimeout(() => {
        shownAt.current = Date.now()
        setShown(latest.current)
      }, SHOW_AFTER_MS)
      return () => window.clearTimeout(t)
    }
    if (!shownAt.current) return
    const t = window.setTimeout(
      () => {
        shownAt.current = 0
        setShown(null)
      },
      Math.max(0, shownAt.current + MIN_VISIBLE_MS - Date.now()),
    )
    return () => window.clearTimeout(t)
  }, [problem])

  // While showing, keep the text in step with the latest state.
  useEffect(() => {
    if (shownAt.current && status) setShown(status)
  }, [status?.label, status?.dot])

  return shown
}
