/** Per-device UI preferences (not synced): e.g. which store you're shopping at. */
import { useSyncExternalStore } from 'react'

const STORAGE_KEY = 'grocery-list:prefs'

interface Prefs {
  storeId: string | null // list view: one store's list, or null for all stores
  addStoreId: string | null // in the all-stores view, which store's list new items join
}

const DEFAULTS: Prefs = { storeId: null, addStoreId: null }

let prefs: Prefs = read()
const listeners = new Set<() => void>()

function read(): Prefs {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  prefs = { ...prefs, [key]: value }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // private mode: keep it for this session
  }
  for (const fn of listeners) fn()
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => prefs,
  )
}
