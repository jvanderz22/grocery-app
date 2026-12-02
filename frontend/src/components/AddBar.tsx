/**
 * The add row at the top of the list: a type-ahead over remembered items, the
 * quick-add menu, "Maybe" (soft-add), an optional quantity, and which store's
 * list new items join.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { groupByCategory, normalize, orderedCategories, suggest } from '../model'
import { addItem, type Snapshot } from '../store'
import type { Product, Store } from '../types'
import { setPref, usePrefs } from '../prefs'
import { showToast } from '../toast'
import { BoltIcon, CheckIcon, HouseIcon, RadioChips, inputClass, primaryButton } from './ui'

const MAX_MATCHES = 6

/**
 * The store a new item goes to. Viewing one store's list: that store. Viewing
 * all: the one last picked in the "For" row on this device, else the first.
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

  const onList = new Set(s.items.filter((i) => !i.checked).map((i) => normalize(i.name)))
  const query = normalize(draft)
  const matches = query ? suggest(s.products, draft, onList, MAX_MATCHES) : []
  const showMatches = focused && !dismissed && matches.length > 0
  // Typing the start of a remembered name highlights it, so Enter completes it.
  // Arrow keys override; ArrowUp past the top goes back to exactly what you typed.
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
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setPicked(Math.min(highlighted + 1, matches.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setPicked(Math.max(highlighted - 1, -1))
    } else if (e.key === 'Escape') {
      setDismissed(true)
    }
  }

  return (
    <div
      ref={wrapper}
      className="relative"
      onFocus={() => setInside(true)}
      // Delayed like the input's own blur, so a tap on a store chip lands before the row hides.
      onBlur={() => window.setTimeout(() => setInside(!!wrapper.current?.contains(document.activeElement)), 150)}
    >
      <form id={formId} onSubmit={submit} className="mt-2.5 flex gap-1.5">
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
            menuOpen
              ? 'border-green-600 bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-400'
              : 'border-neutral-300 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-900'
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
          className="flex shrink-0 items-center gap-1 rounded-lg border border-amber-500 px-3 text-sm font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-40 dark:text-amber-400 dark:hover:bg-amber-950"
        >
          <HouseIcon className="h-5 w-5" />
          <span className="hidden min-[420px]:inline">Maybe</span>
        </button>
        <button type="submit" disabled={!draft.trim()} className={`${primaryButton} shrink-0 px-3.5`}>
          Add
        </button>
      </form>

      <ul
        id={listId}
        role="listbox"
        aria-label="Past items"
        hidden={!showMatches}
        className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-lg dark:border-neutral-800 dark:bg-neutral-900"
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
                i === highlighted ? 'bg-green-50 dark:bg-green-950' : ''
              }`}
            >
              <span className="min-w-0 flex-1 truncate">
                <Highlight text={p.name} query={query} />
              </span>
              {p.category_id && s.category.has(p.category_id) && (
                <span className="shrink-0 text-xs text-neutral-500">{s.category.get(p.category_id)!.name}</span>
              )}
            </li>
          ))}
      </ul>

      {menuOpen && <QuickAddMenu s={s} store={store} onList={onList} onAdd={add} close={() => setMenuOpen(false)} />}

      {/* Only while adding, to keep the header short. On one store's tab the store is implied. */}
      {(focused || inside || draft || qty || menuOpen) && (
        <div className="mt-2 flex items-center gap-3">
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
          {!store && s.stores.length > 0 && (
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="shrink-0 text-xs text-neutral-500">Adding to</span>
              <RadioChips
                small
                label="Add to which store's list"
                options={s.stores.map((st) => ({ id: st.id, label: st.name }))}
                value={addStore}
                onChange={(id) => {
                  setPref('addStoreId', id)
                  input.current?.focus()
                }}
              />
            </div>
          )}
        </div>
      )}

    </div>
  )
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
 * Dropdown of the items pinned to quick-add (Settings → Items), grouped in aisle
 * order. Stays open so you can tap several; items already on the list show a check.
 * With nothing pinned yet it offers the most-added items instead.
 */
function QuickAddMenu({
  s,
  store,
  onList,
  onAdd,
  close,
}: {
  s: Snapshot
  store: Store | null
  onList: Set<string>
  onAdd: (name: string) => void
  close: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node
      // The toggle button handles its own clicks.
      if (ref.current?.contains(target) || (target as Element).closest?.('[aria-label="Quick add"]')) return
      close()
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
      className="absolute inset-x-0 top-full z-30 mt-1 flex max-h-[60dvh] flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-lg dark:border-neutral-800 dark:bg-neutral-900"
    >
      <div className="overflow-y-auto py-1">
        {rows.length === 0 ? (
          <p className="px-3 py-4 text-sm text-neutral-500">
            Nothing here yet. Star items in Settings to put them in quick add.
          </p>
        ) : (
          groups.map((g, gi) => (
            <div key={g.category?.id ?? gi}>
              <div className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-neutral-500 uppercase">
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
                    className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-neutral-100 disabled:hover:bg-transparent dark:hover:bg-neutral-800"
                  >
                    <span className={`min-w-0 flex-1 truncate ${there ? 'text-neutral-400' : ''}`}>{p.name}</span>
                    {there ? (
                      <span className="flex items-center gap-1 text-xs text-green-700 dark:text-green-400">
                        <CheckIcon className="h-3.5 w-3.5" /> On the list
                      </span>
                    ) : (
                      <span className="text-lg leading-none text-green-700 dark:text-green-400">+</span>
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
        className="border-t border-neutral-200 px-3 py-2.5 text-center text-sm font-medium text-green-700 dark:border-neutral-800 dark:text-green-400"
      >
        Edit quick-add items
      </a>
    </div>
  )
}
