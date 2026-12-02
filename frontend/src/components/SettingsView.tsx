import { useState, type FormEvent, type ReactNode } from 'react'
import { normalize, orderedCategories } from '../model'
import { addNamed, remove, reorderCategories, save, setQuickAdd, useData, type Snapshot } from '../store'
import { STORE_COLORS, type StoreColor } from '../colors'
import { CheckIcon, ChevronIcon, Chip, StarIcon, StoreDot, TopBar, XIcon, inputClass, primaryButton } from './ui'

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

/** Name that saves when you leave the field. */
function NameInput({ value, onSave, label }: { value: string; onSave: (v: string) => void; label: string }) {
  const [draft, setDraft] = useState(value)
  const [focused, setFocused] = useState(false)
  const shown = focused ? draft : value
  return (
    <input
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
      className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-2 text-base underline decoration-line-strong decoration-dotted underline-offset-4 focus:border-accent focus:no-underline focus:outline-none"
    />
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
      hint="Each store has its own list and its own color. Switch between them with the tabs at the top of the list. Tap a name to rename it, or its dot to change its color."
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
                  <NameInput label="Store name" value={st.name} onSave={(name) => save('store', st.id, { name })} />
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
                      save('store', st.id, { color: c })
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

  function move(i: number, delta: number) {
    const ids = ordered.map((c) => c.id)
    const j = i + delta
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    reorderCategories(store?.id ?? null, ids)
  }

  return (
    <Panel
      title="Categories & aisle order"
      hint="The list is grouped by category in this order. Give each store its own order to match how you walk it. Tap a name to rename it."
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
              onClick={() => save('store', store.id, { category_order: [] })}
              className="text-xs text-muted underline"
            >
              Reset to default
            </button>
          )}
        </div>
      )}
      <ul className={listClass}>
        {ordered.map((c, i) => (
          <li key={c.id} className={rowClass}>
            <NameInput label="Category name" value={c.name} onSave={(name) => save('category', c.id, { name })} />
            <button
              type="button"
              aria-label={`Move ${c.name} up`}
              disabled={i === 0}
              onClick={() => move(i, -1)}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-hover disabled:opacity-20"
            >
              <ChevronIcon dir="up" className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label={`Move ${c.name} down`}
              disabled={i === ordered.length - 1}
              onClick={() => move(i, 1)}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-hover disabled:opacity-20"
            >
              <ChevronIcon dir="down" className="h-5 w-5" />
            </button>
            <DeleteButton
              label={`Delete ${c.name}`}
              onClick={() =>
                window.confirm(`Delete ${c.name}? Its items move to Other.`) && remove('category', c.id)
              }
            />
          </li>
        ))}
      </ul>
      <AddForm placeholder="Add a category" onAdd={(n) => addNamed('category', n)} />
    </Panel>
  )
}

/**
 * Everything that's ever been on the list (plus anything added here), with its
 * category and whether it's in the quick-add menu. The search box doubles as
 * "add to quick add" for something that isn't remembered yet.
 */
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
      hint="Star an item to put it in the ⚡ quick-add menu. Categories set here are used whenever the item is added."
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
      <div className="mt-2 mb-2 flex gap-1.5">
        <Chip on={onlyQuick} onClick={() => setOnlyQuick(true)}>
          Quick add ({pinnedCount})
        </Chip>
        <Chip on={!onlyQuick} onClick={() => setOnlyQuick(false)}>
          All items ({s.products.length})
        </Chip>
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
                onClick={() => save('product', p.id, { pinned: !p.pinned })}
                className={`grid h-9 w-9 shrink-0 place-items-center ${
                  p.pinned ? 'text-tag-strong' : 'text-line-strong hover:text-tag-strong'
                }`}
              >
                <StarIcon filled={p.pinned} />
              </button>
              <div className="min-w-0 flex-1">
                <div className="truncate">{p.name}</div>
                <div className="text-xs text-muted">
                  {p.use_count ? `Added ${p.use_count} ${p.use_count === 1 ? 'time' : 'times'}` : 'Not bought yet'}
                </div>
              </div>
              <select
                aria-label={`Category for ${p.name}`}
                value={p.category_id && s.category.has(p.category_id) ? p.category_id : ''}
                onChange={(e) => save('product', p.id, { category_id: e.target.value || null })}
                className="max-w-[8.5rem] rounded-md border border-line-strong bg-transparent px-1.5 py-1.5 text-base"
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
