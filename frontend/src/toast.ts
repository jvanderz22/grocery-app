/** One transient message at a time, optionally with an Undo action. */
import { useSyncExternalStore } from 'react'

export interface Toast {
  id: number
  message: string
  undo?: () => void
}

let current: Toast | null = null
let timer: number | undefined
let seq = 0
const listeners = new Set<() => void>()

function emit() {
  for (const fn of listeners) fn()
}

export function showToast(message: string, undo?: () => void, ms = undo ? 5000 : 2500) {
  window.clearTimeout(timer)
  current = { id: ++seq, message, undo }
  emit()
  timer = window.setTimeout(dismissToast, ms)
}

export function dismissToast() {
  window.clearTimeout(timer)
  current = null
  emit()
}

export function useToast(): Toast | null {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => current,
  )
}
