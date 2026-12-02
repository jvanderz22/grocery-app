/**
 * The add bar: one field for adding to the list, fixed at the bottom on phones
 * (thumb reach) and sticky at the top on wide screens. While you're adding it
 * grows the rest: your quick-add items as one-tap chips (swapped for matches
 * once you type), an optional quantity, "Check at home", and which store's
 * list new items join.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { groupByCategory, normalize, orderedCategories, suggest } from '../model'
import { addItem, type Snapshot } from '../store'
import type { Product, Store } from '../types'
import { setPref, usePrefs } from '../prefs'
import { showToast } from '../toast'
import { ChevronIcon, HouseIcon, PlusIcon, StoreDot } from './ui'

const MAX_MATCHES = 6
const MAX_CHIPS = 12

/** Field look for this bar's inputs. Its own padding/height, so nothing fights inputClass's.
 *  16px text keeps iOS from zooming in on focus. */
const field =
  'rounded-lg border border-line-strong bg-surface text-base outline-none focus:border-accent focus:ring-2 focus:ring-accent/20'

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
  const [soft, setSoft] = useState(false) // "Check at home": adds go to that section instead
  const addStore = addStoreFor(s, store, prefs.addStoreId)
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false) // Escape hides matches until you type again
  const [picked, setPicked] = useState<number | null>(null) // null: automatic highlight
  const [inside, setInside] = useState(false) // focus is somewhere in the add bar
  const wrapper = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const formId = useId()

  const composing = focused || inside
  const keyboard = useOnScreenKeyboard(composing)
  // Matches open upward from the bottom bar, but downward from the top bar on wide screens.
  const upward = !useMedia('(min-width: 64rem)')

  // "Check at home" lasts while you're adding, so several maybes can go in a row.
  useEffect(() => {
    if (!composing && !draft) setSoft(false)
  }, [composing, draft])

  const onList = new Set(s.items.filter((i) => !i.checked).map((i) => normalize(i.name)))
  const query = normalize(draft)
  const matches = query ? suggest(s.products, draft, onList, MAX_MATCHES) : []
  const showMatches = focused && !dismissed && matches.length > 0
  // Typing the start of a remembered name highlights it, so Enter completes it.
  // Arrow keys override; going back past the nearest match returns to exactly what you typed.
  const auto = matches[0]?.id.startsWith(query) ? 0 : -1
  const highlighted = showMatches ? (picked ?? auto) : -1

  function add(name: string) {
    if (!name.trim()) return
    if (!addItem(name, { storeIds: addStore ? [addStore] : [], soft, note: qty }))
      showToast(`${name.trim()} is already on the list`)
    setDraft('')
    setQty('')
    setPicked(null)
  }

  function submit(ev: FormEvent) {
    ev.preventDefault()
    add(highlighted >= 0 ? matches[highlighted].name : draft)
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

  // Phones show the extras only while adding, to keep the bar to one line. Wide
  // screens always show them: there's room, and the list doesn't jump on focus.
  const adding = composing || !!draft || !!qty || !upward

  return (
    <div
      ref={wrapper}
      data-addbar
      // Above the tab bar; while typing on a phone, right on top of the keyboard instead.
      // Wide screens: sticky across the top of the list (first in the column via order).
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
      // Delayed like the input's own blur, so a tap on a chip or the store picker lands first.
      onBlur={() => window.setTimeout(() => setInside(!!wrapper.current?.contains(document.activeElement)), 150)}
    >
      {/* Phones, top to bottom: quick-add chips, options, the field (nearest the thumb).
          Wide screens: the field with its options beside it, then the chips. */}
      <div className="mx-auto flex max-w-xl flex-col gap-2 lg:mx-0 lg:max-w-5xl">
        {adding && (!query || !upward) && <QuickAdd s={s} store={store} onList={onList} onAdd={add} />}

        {/* Matches open from this row: above it on phones, below the field on wide screens. */}
        <div className="relative flex flex-col-reverse gap-2 lg:flex-row lg:items-center lg:gap-3">
          <ul
            id={listId}
            role="listbox"
            aria-label="Past items"
            hidden={!showMatches}
            className="absolute inset-x-0 bottom-full z-30 mb-2 flex flex-col-reverse overflow-hidden rounded-xl border border-line bg-surface shadow-lg lg:top-full lg:right-auto lg:bottom-auto lg:mt-2 lg:mb-0 lg:w-full lg:max-w-xl lg:flex-col"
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

          <form id={formId} onSubmit={submit} className="relative lg:flex-1">
            <PlusIcon className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-muted" />
            <input
              ref={input}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value)
                setPicked(null)
                setDismissed(false)
              }}
              onKeyDown={onKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={() => window.setTimeout(() => setFocused(document.activeElement === input.current), 150)}
              placeholder={soft ? 'Add something to check at home' : 'Add an item'}
              enterKeyHint="done"
              maxLength={200}
              autoComplete="off"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={showMatches}
              aria-controls={listId}
              aria-activedescendant={highlighted >= 0 ? `${listId}-${highlighted}` : undefined}
              className={`${field} h-12 w-full pl-11 ${draft.trim() ? 'pr-32' : 'pr-3'}`}
            />
            {draft.trim() && (
              <button
                type="submit"
                className={`absolute top-1/2 right-1.5 h-9 -translate-y-1/2 rounded-lg px-3.5 text-sm font-semibold ${
                  soft ? 'bg-tag text-on-tag hover:bg-tag/85' : 'bg-accent text-on-accent hover:bg-accent/90'
                }`}
              >
                {soft ? 'Add to check' : 'Add'}
              </button>
            )}
          </form>
          {adding && (
            <div className="flex items-center gap-2">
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
                className={`${field} h-8 w-20 shrink-0 px-2.5`}
              />
              <button
                type="button"
                aria-pressed={soft}
                onClick={() => {
                  setSoft((v) => !v)
                  input.current?.focus()
                }}
                title="Put what you add in “Check at home first”"
                className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm ${
                  soft ? 'border-tag bg-tag text-on-tag' : 'border-line-strong text-muted hover:bg-hover'
                }`}
              >
                <HouseIcon className="h-4 w-4" />
                Check at home
              </button>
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

        </div>
      </div>
    </div>
  )
}

/**
 * Your quick-add items (starred in Settings) as one-tap chips, in aisle order,
 * leaving out what's already on the list. Nothing starred yet: the most-added
 * items. Chips keep focus in the field so the keyboard stays up between taps.
 */
function QuickAdd({
  s,
  store,
  onList,
  onAdd,
}: {
  s: Snapshot
  store: Store | null
  onList: Set<string>
  onAdd: (name: string) => void
}) {
  const pinned = s.products.filter((p) => p.pinned)
  const rows: Product[] = pinned.length
    ? groupByCategory(
        pinned.filter((p) => !onList.has(p.id)),
        orderedCategories(s.categories, store),
      ).flatMap((g) => g.items)
    : suggest(s.products, '', onList, MAX_CHIPS)

  const chip = 'flex h-9 shrink-0 items-center gap-1 rounded-full border px-3 text-sm whitespace-nowrap'
  return (
    <div role="group" aria-label="Quick add" className="no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3 lg:order-last lg:mx-0 lg:flex-wrap lg:px-0">
      {rows.slice(0, MAX_CHIPS).map((p) => (
        <button
          key={p.id}
          type="button"
          aria-label={`Add ${p.name}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onAdd(p.name)}
          className={`${chip} border-line-strong bg-surface hover:bg-hover`}
        >
          <PlusIcon className="h-3.5 w-3.5 text-muted" />
          {p.name}
        </button>
      ))}
      <a href="#settings" className={`${chip} border-transparent text-muted hover:text-ink`}>
        {pinned.length ? 'Edit quick add' : 'Star items for quick add'}
      </a>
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
      <span className="sr-only lg:not-sr-only">Adding to</span>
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
 * and `inset` stays 0.
 */
function useOnScreenKeyboard(composing: boolean) {
  const coarse = useMedia('(pointer: coarse)')
  const active = composing && coarse
  const [inset, setInset] = useState(0)

  useEffect(() => {
    if (!active) return
    const root = document.documentElement
    root.dataset.composing = ''
    const view = window.visualViewport
    const update = () =>
      setInset(view ? Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop)) : 0)
    update()
    view?.addEventListener('resize', update)
    view?.addEventListener('scroll', update)
    return () => {
      delete root.dataset.composing
      view?.removeEventListener('resize', update)
      view?.removeEventListener('scroll', update)
      setInset(0)
    }
  }, [active])

  return { active, inset }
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
