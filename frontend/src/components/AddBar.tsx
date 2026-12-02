/**
 * The add bar, fixed at the bottom of the list within thumb reach: a type-ahead
 * over remembered items, the quick-add menu, "Maybe" (soft-add), an optional
 * quantity, and which store's list new items join.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { groupByCategory, normalize, orderedCategories, suggest } from '../model'
import { addItem, type Snapshot } from '../store'
import type { Product, Store } from '../types'
import { setPref, usePrefs } from '../prefs'
import { showToast } from '../toast'
import { BoltIcon, CheckIcon, ChevronIcon, HouseIcon, StoreDot, inputClass, primaryButton } from './ui'

const MAX_MATCHES = 6

/**
 * The store a new item goes to. Viewing one store's list: that store. Viewing
 * all: the one last picked in "Adding to" on this device, else the first.
 * Null only while there are no stores at all.
 */
export function addStoreFor(s: Snapshot, viewing: Store | null, picked: string | null): string | null {
  if (viewing) return viewing.id
  if (picked && s.store.has(picked)) return picked
  return s.stores[0]?.id ?? null
}

export function AddBar({ s, store }: { s: Snapshot; store: Store | null }) {
  const prefs = usePrefs()
  const [draft, setDraft] = useState('')
  const [qty, setQty] = useState('') // optional; becomes the item's note
  const addStore = addStoreFor(s, store, prefs.addStoreId)
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false) // Escape hides matches until you type again
  const [picked, setPicked] = useState<number | null>(null) // null: automatic highlight
  const [menuOpen, setMenuOpen] = useState(false)
  const [inside, setInside] = useState(false) // focus is somewhere in the add bar
  const wrapper = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const formId = useId()

  const composing = focused || inside
  const keyboard = useOnScreenKeyboard(composing)
  // Matches open upward from the bottom bar, but downward from the top bar on wide screens.
  const upward = !useMedia('(min-width: 64rem)')

  const onList = new Set(s.items.filter((i) => !i.checked).map((i) => normalize(i.name)))
  const query = normalize(draft)
  const matches = query ? suggest(s.products, draft, onList, MAX_MATCHES) : []
  const showMatches = focused && !dismissed && matches.length > 0
  // Typing the start of a remembered name highlights it, so Enter completes it.
  // Arrow keys override; going back past the nearest match returns to exactly what you typed.
  const auto = matches[0]?.id.startsWith(query) ? 0 : -1
  const highlighted = showMatches ? (picked ?? auto) : -1

  function add(name: string, soft = false) {
    if (!name.trim()) return
    if (!addItem(name, { storeIds: addStore ? [addStore] : [], soft, note: qty }))
      showToast(`${name.trim()} is already on the list`)
    setDraft('')
    setQty('')
    setPicked(null)
  }

  /** What Add / Maybe / Enter would add right now. */
  const chosen = () => (highlighted >= 0 ? matches[highlighted].name : draft)

  function submit(ev: FormEvent) {
    ev.preventDefault()
    add(chosen())
    input.current?.focus() // stay in the box for rapid entry
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!showMatches) return
    // The best match sits nearest the box, so the key pointing away from the box goes down the list.
    const away = upward ? 'ArrowUp' : 'ArrowDown'
    const toward = upward ? 'ArrowDown' : 'ArrowUp'
    if (e.key === away) {
      e.preventDefault()
      setPicked(Math.min(highlighted + 1, matches.length - 1))
    } else if (e.key === toward) {
      e.preventDefault()
      setPicked(Math.max(highlighted - 1, -1))
    } else if (e.key === 'Escape') {
      setDismissed(true)
    }
  }

  return (
    <div
      ref={wrapper}
      data-addbar
      // Above the tab bar; while typing on a phone, right on top of the keyboard instead.
      // Wide screens: sticky across the top of the list instead (first in the column via order).
      className={`fixed inset-x-0 z-20 border-t border-line bg-paper/95 px-3 pt-2 backdrop-blur lg:sticky lg:top-0 lg:bottom-auto lg:order-first lg:border-t-0 lg:border-b lg:px-7 lg:pt-5 lg:pb-3 ${
        keyboard.active ? '' : 'bottom-[var(--tabbar)] pb-2'
      }`}
      style={
        keyboard.active
          ? {
              bottom: keyboard.inset,
              paddingBottom: keyboard.inset ? '0.5rem' : 'max(0.5rem, env(safe-area-inset-bottom))',
            }
          : undefined
      }
      onFocus={() => setInside(true)}
      // Delayed like the input's own blur, so a tap on the store picker lands before the row hides.
      onBlur={() => window.setTimeout(() => setInside(!!wrapper.current?.contains(document.activeElement)), 150)}
    >
      <div className="relative mx-auto flex max-w-xl flex-col lg:mx-0 lg:max-w-3xl">
        <ul
          id={listId}
          role="listbox"
          aria-label="Past items"
          hidden={!showMatches}
          className="absolute inset-x-0 bottom-full z-30 mb-2 flex flex-col-reverse overflow-hidden rounded-xl border border-line bg-surface shadow-lg lg:top-full lg:bottom-auto lg:mt-2 lg:mb-0 lg:flex-col"
        >
          {showMatches &&
            matches.map((p, i) => (
              <li
                key={p.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === highlighted}
                // mousedown, not click: keep focus in the input so the keyboard stays up.
                onMouseDown={(e) => {
                  e.preventDefault()
                  add(p.name)
                }}
                onMouseEnter={() => setPicked(i)}
                className={`flex cursor-pointer items-baseline gap-2 px-3 py-2.5 ${
                  i === highlighted ? 'bg-accent/10' : ''
                }`}
              >
                <span className="min-w-0 flex-1 truncate">
                  <Highlight text={p.name} query={query} />
                </span>
                {p.category_id && s.category.has(p.category_id) && (
                  <span className="shrink-0 text-xs text-muted">{s.category.get(p.category_id)!.name}</span>
                )}
              </li>
            ))}
        </ul>

        {menuOpen && (
          <QuickAddMenu
            s={s}
            store={store}
            onList={onList}
            onAdd={add}
            maxHeight={keyboard.room}
            close={() => setMenuOpen(false)}
          />
        )}

        {/* Only while adding, to keep the bar short. On one store's tab the store is implied. */}
        {(composing || draft || qty || menuOpen) && (
          <div className="mb-2 flex items-center gap-3 lg:order-last lg:mt-2 lg:mb-0">
            <input
              form={formId}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder="Qty"
              aria-label="Quantity (optional)"
              title="Quantity (optional), e.g. 2 or 1 lb"
              enterKeyHint="done"
              maxLength={40}
              autoComplete="off"
              className={`${inputClass} w-24 shrink-0 py-1`}
            />
            {!store && addStore && (
              <StorePicker
                s={s}
                value={addStore}
                onChange={(id) => {
                  setPref('addStoreId', id)
                  input.current?.focus()
                }}
              />
            )}
          </div>
        )}

        <form id={formId} onSubmit={submit} className="flex gap-1.5">
          <input
            ref={input}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              setPicked(null)
              setDismissed(false)
            }}
            onKeyDown={onKeyDown}
            onFocus={() => {
              setFocused(true)
              setMenuOpen(false)
            }}
            onBlur={() => window.setTimeout(() => setFocused(document.activeElement === input.current), 150)}
            placeholder="Add an item"
            enterKeyHint="done"
            maxLength={200}
            autoComplete="off"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showMatches}
            aria-controls={listId}
            aria-activedescendant={highlighted >= 0 ? `${listId}-${highlighted}` : undefined}
            className={`${inputClass} flex-1`}
          />
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Quick add"
            aria-haspopup="true"
            aria-expanded={menuOpen}
            title="Quick add"
            className={`grid w-11 shrink-0 place-items-center rounded-lg border ${
              menuOpen ? 'border-accent bg-accent/10 text-accent' : 'border-line-strong text-muted hover:bg-hover'
            }`}
          >
            <BoltIcon className="h-5 w-5" />
          </button>
          <button
            type="button"
            disabled={!draft.trim()}
            onClick={() => {
              add(chosen(), true)
              input.current?.focus()
            }}
            title="Add it, but check at home first"
            aria-label="Maybe: add it, but check at home first"
            className="flex shrink-0 items-center gap-1 rounded-lg border border-tag-strong px-3 text-sm font-medium text-tag-ink hover:bg-tag-soft disabled:opacity-40"
          >
            <HouseIcon className="h-5 w-5" />
            <span className="hidden min-[420px]:inline">Maybe</span>
          </button>
          <button type="submit" disabled={!draft.trim()} className={`${primaryButton} shrink-0 px-3.5`}>
            Add
          </button>
        </form>
      </div>
    </div>
  )
}

/**
 * "Adding to ● Costco": which store's list new items join, when viewing all
 * stores. A native select under a styled label, so phones get their own picker.
 */
function StorePicker({ s, value, onChange }: { s: Snapshot; value: string; onChange: (id: string) => void }) {
  return (
    <label className="flex min-w-0 items-center gap-2 text-sm text-muted">
      <span className="shrink-0">Adding to</span>
      <span
        data-store-color={s.storeColor.get(value)}
        className="relative flex h-8 min-w-0 items-center gap-1.5 rounded-full border border-line-strong pr-7 pl-2.5 text-ink focus-within:ring-2 focus-within:ring-store/30"
      >
        <StoreDot />
        <span className="truncate">{s.store.get(value)?.name}</span>
        <ChevronIcon dir="down" className="absolute right-2 h-3.5 w-3.5 text-muted" />
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label="Add to which store's list"
          className="absolute inset-0 cursor-pointer opacity-0"
        >
          {s.stores.map((st) => (
            <option key={st.id} value={st.id}>
              {st.name}
            </option>
          ))}
        </select>
      </span>
    </label>
  )
}

/**
 * Where the on-screen keyboard is, while `composing` on a touch screen. iOS
 * overlays the keyboard on the page without resizing it, so `inset` is how far
 * up from the bottom of the layout it reaches (from the visual viewport); on
 * Android, with `interactive-widget=resizes-content`, the page shrinks instead
 * and `inset` stays 0. `room` is the visible height left for a menu above the bar.
 */
function useOnScreenKeyboard(composing: boolean) {
  const coarse = useMedia('(pointer: coarse)')
  const active = composing && coarse
  const [vv, setVv] = useState({ inset: 0, height: window.innerHeight })

  useEffect(() => {
    if (!active) return
    const root = document.documentElement
    root.dataset.composing = ''
    const view = window.visualViewport
    const update = () => {
      const height = view?.height ?? window.innerHeight
      const inset = view ? Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop)) : 0
      setVv({ inset, height })
    }
    update()
    view?.addEventListener('resize', update)
    view?.addEventListener('scroll', update)
    return () => {
      delete root.dataset.composing
      view?.removeEventListener('resize', update)
      view?.removeEventListener('scroll', update)
      setVv({ inset: 0, height: window.innerHeight })
    }
  }, [active])

  return { active, inset: vv.inset, room: Math.max(160, vv.height - 160) }
}

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const onChange = () => setOn(m.matches)
    m.addEventListener('change', onChange)
    return () => m.removeEventListener('change', onChange)
  }, [query])
  return on
}

/** Bold the part of `text` that matches what was typed. */
function Highlight({ text, query }: { text: string; query: string }) {
  const at = text.toLowerCase().indexOf(query)
  if (!query || at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <strong className="font-semibold">{text.slice(at, at + query.length)}</strong>
      {text.slice(at + query.length)}
    </>
  )
}

/**
 * Menu of the items pinned to quick-add (Settings → Items), grouped in aisle
 * order, opening upward from the add bar. Stays open so you can tap several;
 * items already on the list show a check. With nothing pinned yet it offers
 * the most-added items instead.
 */
function QuickAddMenu({
  s,
  store,
  onList,
  onAdd,
  maxHeight,
  close,
}: {
  s: Snapshot
  store: Store | null
  onList: Set<string>
  onAdd: (name: string) => void
  maxHeight: number
  close: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node
      // The toggle button handles its own clicks.
      if (ref.current?.contains(target) || (target as Element).closest?.('[aria-label="Quick add"]')) return
      close()
      // A tap that closes the menu shouldn't also land on what's under it (e.g. check off an item).
      const swallow = (ev: MouseEvent) => {
        ev.preventDefault()
        ev.stopPropagation()
      }
      document.addEventListener('click', swallow, { capture: true, once: true })
      window.setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 600)
    }
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [close])

  const pinned = s.products.filter((p) => p.pinned)
  const fallback = pinned.length === 0
  const rows: Product[] = fallback ? suggest(s.products, '', new Set(), 10) : pinned
  const groups = fallback
    ? [{ category: null, items: rows }]
    : groupByCategory(rows, orderedCategories(s.categories, store))

  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Quick add"
      style={{ maxHeight: `min(60dvh, ${maxHeight}px)` }}
      className="absolute inset-x-0 bottom-full z-30 mb-2 flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-lg lg:top-full lg:bottom-auto lg:mt-2 lg:mb-0"
    >
      <div className="overflow-y-auto py-1">
        {rows.length === 0 ? (
          <p className="px-3 py-4 text-sm text-muted">
            Nothing here yet. Star items in Settings to put them in quick add.
          </p>
        ) : (
          groups.map((g, gi) => (
            <div key={g.category?.id ?? gi}>
              <div className="px-3 pt-2 pb-1 text-sm font-semibold text-muted">
                {fallback ? 'Most added' : (g.category?.name ?? 'Other')}
              </div>
              {g.items.map((p) => {
                const there = onList.has(p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="menuitem"
                    disabled={there}
                    onClick={() => onAdd(p.name)}
                    className="flex min-h-11 w-full items-center gap-2 px-3 text-left hover:bg-hover disabled:hover:bg-transparent"
                  >
                    <span className={`min-w-0 flex-1 truncate ${there ? 'text-faint' : ''}`}>{p.name}</span>
                    {there ? (
                      <span className="flex items-center gap-1 text-xs text-muted">
                        <CheckIcon className="h-3.5 w-3.5" /> On the list
                      </span>
                    ) : (
                      <span className="text-lg leading-none text-accent">+</span>
                    )}
                  </button>
                )
              })}
            </div>
          ))
        )}
      </div>
      <a
        href="#settings"
        onClick={close}
        className="border-t border-line px-3 py-2.5 text-center text-sm font-medium text-accent"
      >
        Edit quick-add items
      </a>
    </div>
  )
}
