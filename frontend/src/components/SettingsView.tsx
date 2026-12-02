import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { normalize, orderedCategories } from '../model'
import { addNamed, remove, reorderCategories, save as saveRow, setQuickAdd, useData, type Snapshot } from '../store'
import { STORE_COLORS, type StoreColor } from '../colors'
import { CheckIcon, PencilIcon, Segmented, StarIcon, StoreDot, TopBar, XIcon, inputClass, primaryButton } from './ui'

export function SettingsView() {
  const s = useData()
  return (
    <>
      <TopBar title="Settings" s={s} />
      <div className="flex flex-1 flex-col gap-8 px-4 pt-4 pb-8 lg:grid lg:max-w-5xl lg:grid-cols-2 lg:items-start lg:gap-x-10 lg:px-7">
        <Items s={s} />
        <div className="flex flex-col gap-8">
          <Categories s={s} />
          <Stores s={s} />
        </div>
      </div>
    </>
  )
}

function Panel({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="font-semibold">{title}</h2>
      {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

function AddForm({ placeholder, onAdd }: { placeholder: string; onAdd: (name: string) => void }) {
  const [draft, setDraft] = useState('')
  function submit(e: FormEvent) {
    e.preventDefault()
    onAdd(draft)
    setDraft('')
  }
  return (
    <form onSubmit={submit} className="mt-2 flex gap-2">
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={placeholder}
        maxLength={200}
        className={`${inputClass} flex-1`}
      />
      <button type="submit" disabled={!draft.trim()} className={primaryButton}>
        Add
      </button>
    </form>
  )
}

/**
 * A name you edit in place: reads as plain text, saves when you leave the field
 * (Enter saves, Escape puts it back). The pencil next to it focuses it.
 */
function NameInput({ value, onSave, label }: { value: string; onSave: (v: string) => void; label: string }) {
  const [draft, setDraft] = useState(value)
  const [focused, setFocused] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const shown = focused ? draft : value
  return (
    <>
      <input
        ref={ref}
        aria-label={label}
        value={shown}
        maxLength={200}
        onFocus={() => {
          setDraft(value)
          setFocused(true)
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setFocused(false)
          if (draft.trim() && draft.trim() !== value) onSave(draft.trim())
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            setDraft(value)
            e.currentTarget.blur()
          }
        }}
        className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-2 text-base outline-none hover:bg-ink/5 focus:border-accent focus:bg-surface"
      />
      {!focused && (
        <button
          type="button"
          aria-label={`Rename ${value}`}
          // mousedown, not click: focus the field before this button takes focus itself.
          onMouseDown={(e) => {
            e.preventDefault()
            ref.current?.select()
          }}
          onClick={() => ref.current?.select()}
          className="grid h-10 w-9 shrink-0 place-items-center text-faint hover:text-ink"
        >
          <PencilIcon />
        </button>
      )}
    </>
  )
}

function DeleteButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid h-9 w-9 shrink-0 place-items-center text-faint hover:text-danger"
    >
      <XIcon />
    </button>
  )
}

const rowClass = 'flex items-center gap-1 border-b border-line last:border-0'
const listClass = 'rounded-xl border border-line px-1'

function Stores({ s }: { s: Snapshot }) {
  const [picking, setPicking] = useState<string | null>(null) // store whose color row is open
  return (
    <Panel
      title="Stores"
      hint="Each store has its own list and its own color. Tap a store's dot to change its color."
    >
      {s.stores.length > 0 && (
        <ul className={listClass}>
          {s.stores.map((st) => {
            const color = s.storeColor.get(st.id)!
            const open = picking === st.id
            return (
              <li key={st.id} className="border-b border-line last:border-0">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-store-color={color}
                    aria-label={`Color for ${st.name}: ${colorLabel(color)}`}
                    aria-expanded={open}
                    onClick={() => setPicking(open ? null : st.id)}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-hover"
                  >
                    <StoreDot className="h-5 w-5" />
                  </button>
                  <NameInput label="Store name" value={st.name} onSave={(name) => saveRow('store', st.id, { name })} />
                  <DeleteButton
                    label={`Delete ${st.name}`}
                    onClick={() => window.confirm(`Delete ${st.name}?`) && remove('store', st.id)}
                  />
                </div>
                {open && (
                  <ColorPicker
                    label={`Color for ${st.name}`}
                    value={color}
                    onChange={(c) => {
                      saveRow('store', st.id, { color: c })
                      setPicking(null)
                    }}
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
      <AddForm placeholder="Add a store" onAdd={(n) => addNamed('store', n)} />
    </Panel>
  )
}

const colorLabel = (id: string) => STORE_COLORS.find((c) => c.id === id)?.label ?? id

/** The store palette as a row of swatches; the current one is ringed and checked. */
function ColorPicker({ label, value, onChange }: { label: string; value: string; onChange: (c: StoreColor) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-8 gap-1.5 px-2 pt-1 pb-3">
      {STORE_COLORS.map((c) => {
        const on = c.id === value
        return (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={c.label}
            title={c.label}
            data-store-color={c.id}
            onClick={() => onChange(c.id)}
            className={`grid aspect-square w-full max-w-10 place-items-center justify-self-center rounded-full bg-store text-on-store ${
              on ? 'ring-2 ring-store ring-offset-2 ring-offset-paper' : ''
            }`}
          >
            {on && <CheckIcon />}
          </button>
        )
      })}
    </div>
  )
}

function Categories({ s }: { s: Snapshot }) {
  const [storeId, setStoreId] = useState('')
  const store = storeId ? (s.store.get(storeId) ?? null) : null
  const ordered = orderedCategories(s.categories, store)
  const save = (ids: string[]) => reorderCategories(store?.id ?? null, ids)
  const drag = useDragReorder(
    ordered.map((c) => c.id),
    save,
  )
  const shown = drag.order.map((id) => s.category.get(id)!).filter(Boolean)

  return (
    <Panel
      title="Categories & aisle order"
      hint="The list is grouped by category in this order. Drag to match how you walk each store; give a store its own order with the menu below."
    >
      {s.stores.length > 0 && (
        <div className="mb-2 flex items-center gap-2 text-sm">
          <span className="shrink-0 text-muted">Order for</span>
          <select value={storeId} onChange={(e) => setStoreId(e.target.value)} className={`${inputClass} min-w-0 flex-1 py-1.5`}>
            <option value="">Default (all stores)</option>
            {s.stores.map((st) => (
              <option key={st.id} value={st.id}>
                {st.name}
              </option>
            ))}
          </select>
          {store && store.category_order.length > 0 && (
            <button
              type="button"
              onClick={() => saveRow('store', store.id, { category_order: [] })}
              className="shrink-0 text-sm text-muted underline underline-offset-2 hover:text-ink"
            >
              Reset
            </button>
          )}
        </div>
      )}
      <ul className={listClass}>
        {shown.map((c, i) => {
          const dragging = drag.dragging === c.id
          return (
            <li
              key={c.id}
              data-id={c.id}
              style={dragging ? { transform: `translateY(${drag.offset}px)` } : undefined}
              className={`${rowClass} ${dragging ? 'relative z-10 rounded-lg border-transparent bg-surface shadow-md' : ''}`}
            >
              <button
                type="button"
                aria-label={`Move ${c.name}: drag, or use the arrow keys`}
                ref={(el) => drag.handleRef(c.id, el)}
                onPointerDown={(e) => drag.start(e, c.id)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp' && i > 0) {
                    e.preventDefault()
                    drag.move(c.id, -1)
                  } else if (e.key === 'ArrowDown' && i < shown.length - 1) {
                    e.preventDefault()
                    drag.move(c.id, 1)
                  }
                }}
                className="grid h-11 w-9 shrink-0 cursor-grab touch-none place-items-center rounded-md text-faint hover:text-ink active:cursor-grabbing"
              >
                <GripIcon />
              </button>
              <NameInput label="Category name" value={c.name} onSave={(name) => saveRow('category', c.id, { name })} />
              <DeleteButton
                label={`Delete ${c.name}`}
                onClick={() =>
                  window.confirm(`Delete ${c.name}? Its items move to Other.`) && remove('category', c.id)
                }
              />
            </li>
          )
        })}
      </ul>
      <AddForm placeholder="Add a category" onAdd={(n) => addNamed('category', n)} />
    </Panel>
  )
}

/**
 * Drag-to-reorder for a list of rows with handles. While dragging, `order` is
 * the order as it would land and `offset` keeps the dragged row under the
 * pointer; letting go saves. Arrow keys on a handle move that row one step
 * (and keep focus on it).
 */
function useDragReorder(ids: string[], onSave: (ids: string[]) => void) {
  const [drag, setDrag] = useState<{ id: string; from: number; to: number; dy: number; rowH: number } | null>(null)
  const handles = useRef(new Map<string, HTMLButtonElement>())
  const refocus = useRef<string | null>(null)

  useEffect(() => {
    if (!refocus.current) return
    handles.current.get(refocus.current)?.focus()
    refocus.current = null
  })

  let order = ids
  if (drag) {
    order = ids.filter((id) => id !== drag.id)
    order.splice(drag.to, 0, drag.id)
  }

  function start(e: ReactPointerEvent, id: string) {
    if (e.button !== 0) return
    const row = (e.currentTarget as HTMLElement).closest('li')
    if (!row) return
    e.preventDefault()
    const from = ids.indexOf(id)
    const rowH = row.getBoundingClientRect().height
    const y0 = e.clientY
    setDrag({ id, from, to: from, dy: 0, rowH })
    const onMove = (ev: PointerEvent) => {
      const dy = ev.clientY - y0
      const to = Math.max(0, Math.min(ids.length - 1, from + Math.round(dy / rowH)))
      setDrag({ id, from, to, dy, rowH })
    }
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      const to = Math.max(0, Math.min(ids.length - 1, from + Math.round((ev.clientY - y0) / rowH)))
      setDrag(null)
      if (to !== from) {
        const next = ids.filter((x) => x !== id)
        next.splice(to, 0, id)
        onSave(next)
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  function move(id: string, delta: number) {
    const from = ids.indexOf(id)
    const next = ids.filter((x) => x !== id)
    next.splice(from + delta, 0, id)
    refocus.current = id
    onSave(next)
  }

  return {
    order,
    dragging: drag?.id ?? null,
    // Where the dragged row sits relative to its slot in `order`, so it follows the pointer.
    offset: drag ? drag.dy - (drag.to - drag.from) * drag.rowH : 0,
    start,
    move,
    handleRef(id: string, el: HTMLButtonElement | null) {
      if (el) handles.current.set(id, el)
      else handles.current.delete(id)
    },
  }
}

function GripIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
      {[7, 12, 17].flatMap((y) => [9, 15].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" />))}
    </svg>
  )
}

/**
 * Everything that's ever been on the list (plus anything added here), with its
 * category and whether it's in quick add (the one-tap chips above the add box). The search box doubles as
 * "add to quick add" for something that isn't remembered yet.
 */
function timesAdded(n: number) {
  if (!n) return 'Not bought yet'
  return n === 1 ? 'Added once' : n === 2 ? 'Added twice' : `Added ${n} times`
}

function Items({ s }: { s: Snapshot }) {
  const pinnedCount = s.products.filter((p) => p.pinned).length
  const [query, setQuery] = useState('')
  const [onlyQuick, setOnlyQuick] = useState(pinnedCount > 0)
  const q = normalize(query)
  const products = s.products
    .filter((p) => (!onlyQuick || p.pinned) && (!q || p.id.includes(q)))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.use_count - a.use_count || a.name.localeCompare(b.name))
  const isNew = q && !s.product.has(q)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!q) return
    setQuickAdd(query, true)
    setQuery('')
  }

  return (
    <Panel
      title="Items & quick add"
      hint="Starred items show as one-tap chips when you add to the list. Categories set here are used whenever the item is added."
    >
      <form onSubmit={submit} className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search, or type a new item"
          maxLength={200}
          className={`${inputClass} flex-1`}
        />
        <button type="submit" disabled={!q} className={primaryButton}>
          {isNew ? 'Add' : 'Star'}
        </button>
      </form>
      <div className="mt-2 mb-2">
        <Segmented
          label="Show"
          options={[
            { id: 'quick', label: `Quick add · ${pinnedCount}` },
            { id: 'all', label: `All items · ${s.products.length}` },
          ]}
          value={onlyQuick ? 'quick' : 'all'}
          onChange={(id) => setOnlyQuick(id === 'quick')}
        />
      </div>
      {products.length === 0 ? (
        <p className="py-2 text-sm text-muted">
          {q
            ? `No match. Press Add to put “${query.trim()}” in quick add.`
            : onlyQuick
              ? 'Nothing in quick add yet. Star items from All items, or type one above.'
              : 'Nothing yet. Items show up here once they’ve been on the list.'}
        </p>
      ) : (
        <ul className={`${listClass} max-h-[28rem] overflow-y-auto`}>
          {products.map((p) => (
            <li key={p.id} className={`${rowClass} py-1`}>
              <button
                type="button"
                aria-pressed={p.pinned}
                aria-label={p.pinned ? `Remove ${p.name} from quick add` : `Add ${p.name} to quick add`}
                onClick={() => saveRow('product', p.id, { pinned: !p.pinned })}
                className={`grid h-9 w-9 shrink-0 place-items-center ${
                  p.pinned ? 'text-tag-strong' : 'text-line-strong hover:text-tag-strong'
                }`}
              >
                <StarIcon filled={p.pinned} />
              </button>
              <div className="min-w-0 flex-1">
                <div className="truncate">{p.name}</div>
                <div className="text-xs text-muted">{timesAdded(p.use_count)}</div>
              </div>
              <select
                aria-label={`Category for ${p.name}`}
                value={p.category_id && s.category.has(p.category_id) ? p.category_id : ''}
                onChange={(e) => saveRow('product', p.id, { category_id: e.target.value || null })}
                className={`${inputClass} max-w-[9rem] py-1.5 pr-1 pl-2 text-sm`}
              >
                <option value="">No category</option>
                {s.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <DeleteButton label={`Forget ${p.name}`} onClick={() => remove('product', p.id)} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
