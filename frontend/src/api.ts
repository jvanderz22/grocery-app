import { auth } from './auth'

/** The server couldn't be reached: no network, or Fly couldn't route to the machine. */
export class OfflineError extends Error {}

/** A non-2xx answer. `message` is the server's human-readable `detail` when it sent one. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/** Turn FastAPI's `detail` (a string, or a list of validation errors) into one line. */
function detailMessage(body: unknown, fallback: string): string {
  const detail = (body as { detail?: unknown })?.detail
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail) && detail.length) {
    const first = detail[0] as { loc?: unknown[]; msg?: string }
    const field = first.loc?.[first.loc.length - 1]
    const msg = (first.msg ?? '').replace(/^Value error, /, '')
    return field ? `${String(field)[0].toUpperCase()}${String(field).slice(1)}: ${msg}` : msg
  }
  return fallback
}

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const token = auth.header()
  let res: Response
  try {
    res = await fetch(path, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(token ? { Authorization: token } : {}),
        ...init.headers,
      },
    })
  } catch {
    throw new OfflineError('offline')
  }
  // Fly's proxy answers 502/503/504 when the machine can't be reached or woken.
  if (res.status >= 502 && res.status <= 504) throw new OfflineError(`gateway ${res.status}`)
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    // Our session is gone (signed out elsewhere / password changed): drop it so
    // the sign-in screen shows. Queued list changes stay and sync after sign-in.
    if (res.status === 401 && token) auth.logout()
    throw new ApiError(res.status, detailMessage(body, `Request failed (${res.status})`))
  }
  return (res.status === 204 ? null : await res.json()) as T
}

export function errorMessage(e: unknown): string {
  if (e instanceof OfflineError) return "You're offline. Connect to the internet and try again."
  if (e instanceof Error) return e.message
  return 'Something went wrong. Try again.'
}
