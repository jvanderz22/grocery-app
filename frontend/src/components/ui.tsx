import { useEffect, useId, type InputHTMLAttributes, type ReactNode } from 'react'
import { useUser } from '../auth'
import type { Snapshot } from '../store'
import { AccountMenu } from './AccountMenu'
import { SyncBadge } from './SyncBadge'

export const inputClass =
  'min-w-0 rounded-lg border border-line-strong bg-surface px-3 py-2 text-base outline-none focus:border-accent focus:ring-2 focus:ring-accent/20'

export const subtleButton =
  'rounded-md px-2 py-1 text-xs text-muted hover:bg-hover'

export const primaryButton =
  'rounded-lg bg-accent px-4 py-2 font-medium text-on-accent hover:bg-accent/90 disabled:opacity-40'

export const quietButton =
  'rounded-md px-2 py-1 text-sm text-muted hover:bg-hover'

export const secondaryButton =
  'rounded-lg border border-line-strong px-4 py-2 font-medium hover:bg-hover disabled:opacity-40'

/**
 * Sticky page header: the page title (or `lead`, e.g. the list's store tabs, in
 * its place), sync status and the account menu, plus whatever the page adds below.
 */
export function TopBar({
  title,
  lead,
  s,
  right,
  children,
}: {
  title: string
  lead?: ReactNode
  s: Snapshot
  right?: ReactNode
  children?: ReactNode
}) {
  const user = useUser()
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-paper/90 px-3 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2 backdrop-blur lg:px-6 lg:pt-5 lg:pb-3">
      <div className="flex min-h-10 items-center gap-2">
        {lead ? (
          <div className="min-w-0 flex-1">{lead}</div>
        ) : (
          <h1 className="min-w-0 flex-1 truncate pl-1 text-xl font-semibold">{title}</h1>
        )}
        {right}
        {/* On wide screens the side rail shows these. */}
        <div className="contents lg:hidden">
          <SyncBadge s={s} />
          {user && <AccountMenu user={user} />}
        </div>
      </div>
      {children}
    </header>
  )
}

/** Toggleable pill. */
export function Chip({
  on,
  onClick,
  children,
  title,
}: {
  on?: boolean
  onClick: () => void
  children: ReactNode
  title?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={on}
      className={`shrink-0 rounded-full border px-3 py-1 text-sm whitespace-nowrap ${
        on
          ? 'border-accent bg-accent text-on-accent'
          : 'border-line-strong hover:bg-hover'
      }`}
    >
      {children}
    </button>
  )
}

/** Single-choice pills: exactly one option is selected (none only until a value exists). */
export function RadioChips({
  label,
  options,
  value,
  onChange,
  small,
}: {
  label: string
  options: ChoiceOption[]
  value: string | null
  onChange: (id: string) => void
  small?: boolean
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex items-center gap-1.5 overflow-x-auto">
      {options.map((o) => {
        const on = o.id === value
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.id)}
            data-store-color={o.color}
            className={`flex shrink-0 items-center gap-1.5 rounded-full border whitespace-nowrap ${
              small ? 'min-h-8 px-2.5 text-xs' : 'min-h-9 px-3 text-sm'
            } ${
              on
                ? o.color
                  ? 'border-store bg-store text-on-store'
                  : 'border-accent bg-accent text-on-accent'
                : 'border-line-strong hover:bg-hover'
            }`}
          >
            {o.color && !on && <StoreDot />}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/** An option for RadioChips / Segmented. `color` (a store palette key) marks it with that store's color. */
export interface ChoiceOption {
  id: string
  label: string
  color?: string
}

/** A small dot in the nearest store's color (set data-store-color on it or an ancestor). */
export function StoreDot({ className = 'h-2 w-2' }: { className?: string }) {
  return <span aria-hidden="true" className={`shrink-0 rounded-full bg-store ${className}`} />
}

/** Segmented control: switches what the page shows (vs. RadioChips, which pick a value). */
export function Segmented({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: ChoiceOption[]
  value: string
  onChange: (id: string) => void
}) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto rounded-xl bg-hover p-1">
      {options.map((o) => {
        const on = o.id === value
        return (
          <button
            key={o.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.id)}
            data-store-color={o.color}
            // flex-auto: each tab grows from its own width, so long store names keep their room.
            className={`relative flex min-w-0 flex-auto items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap ${
              on ? 'bg-surface text-ink shadow-sm' : 'text-muted'
            } ${
              // The selected store is underlined in its color.
              on && o.color
                ? 'after:absolute after:inset-x-3 after:bottom-0.5 after:h-0.5 after:rounded-full after:bg-store'
                : ''
            }`}
          >
            {o.color && <StoreDot />}
            <span className="truncate">{o.label}</span>
          </button>
        )
      })}
    </div>
  )
}

/** On/off switch with a label; a friendlier tap target than a bare checkbox. */
export function Toggle({
  checked,
  onChange,
  children,
}: {
  checked: boolean
  onChange: (on: boolean) => void
  children: ReactNode
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
      <span>{children}</span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className="relative h-7 w-12 shrink-0 rounded-full bg-line-strong transition-colors peer-checked:bg-tag-strong peer-focus-visible:ring-2 peer-focus-visible:ring-tag-strong/40 after:absolute after:top-0.5 after:left-0.5 after:h-6 after:w-6 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5"
      />
    </label>
  )
}

/** Bottom sheet on phones, centered dialog on wider screens. */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-xl flex-col rounded-t-2xl bg-surface pb-[env(safe-area-inset-bottom)] shadow-xl sm:rounded-2xl"
      >
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <h2 className="flex-1 truncate font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 p-2 text-muted">
            <XIcon />
          </button>
        </div>
        <div className="overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  )
}

export function Label({ children }: { children: ReactNode }) {
  return (
    <div className="mb-1 text-sm font-semibold text-muted">{children}</div>
  )
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between px-3 pt-3 pb-0.5">
      <h2 className="text-sm font-semibold text-muted">{children}</h2>
      {right}
    </div>
  )
}

// --- icons (stroke = currentColor)

const icon = 'h-4 w-4'

export function XIcon({ className = icon }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
    </svg>
  )
}

export function CheckIcon({ className = icon }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="3">
      <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function ChevronIcon({ dir, className = icon }: { dir: 'up' | 'down'; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <path
        d={dir === 'up' ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function PencilIcon({ className = icon }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 20h4L19 9a2.8 2.8 0 00-4-4L4 16v4z" strokeLinejoin="round" />
      <path d="M13.5 6.5l4 4" strokeLinecap="round" />
    </svg>
  )
}

export function HouseIcon({ className = icon }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 11l8-7 8 7M6 9.5V20h12V9.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// --- sign-in, setup and invite screens

export function Field({
  label,
  hint,
  ...input
}: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        className={`${inputClass} w-full`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...input}
      />
      {hint && (
        <span id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </span>
      )}
    </div>
  )
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <p className="text-sm text-danger">{children}</p> : null
}

/** Centered card with the app icon, used by sign-in, setup and invite screens. */
export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="flex w-full max-w-xs flex-col gap-4">
        <div className="flex flex-col items-center gap-2 pb-2 text-center">
          <img src="/icon.svg" alt="" className="h-14 w-14" />
          <h1 className="text-xl font-semibold">{title}</h1>
          {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
        </div>
        {children}
      </div>
    </main>
  )
}

export function BoltIcon({ className = icon }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M13 3L5 13.5h6L10 21l8-10.5h-6L13 3z" strokeLinejoin="round" />
    </svg>
  )
}

export function StarIcon({ filled, className = icon }: { filled?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2">
      <path
        d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5z"
        strokeLinejoin="round"
      />
    </svg>
  )
}
