import { useState } from 'react'
import { useUser } from '../auth'
import { availableAt, byOrder, groupByCategory, itemStores, orderedCategories, type Group } from '../model'
import { setPref, usePrefs } from '../prefs'
import { showToast } from '../toast'
import {
  addNamed,
  confirmNeeded,
  removeItems,
  save,
  setChecked,
  useData,
  type Snapshot,
} from '../store'
import type { Fields, Item, Store } from '../types'
import { AddBar } from './AddBar'
import {
  CheckIcon,
  Label,
  RadioChips,
  Segmented,
  Toggle,
  SectionTitle,
  Sheet,
  TopBar,
  XIcon,
  inputClass,
  primaryButton,
  secondaryButton,
  subtleButton,
} from './ui'

export function ListView() {
  const s = useData()
  const prefs = usePrefs()
  const storeId = prefs.storeId && s.store.has(prefs.storeId) ? prefs.storeId : null
  const store = storeId ? s.store.get(storeId)! : null

  const [editing, setEditing] = useState<string | null>(null)

  const open = s.items.filter((i) => !i.checked)
  const visible = s.items.filter((i) => availableAt(i, storeId, s.store))
  const toCheck = visible.filter((i) => !i.checked && i.needs_check)
  const active = visible.filter((i) => !i.checked && !i.needs_check)
  const done = visible.filter((i) => i.checked)
  const hidden = open.length - toCheck.length - active.length
  const lists = storeLists(active, s, store)
  const editingItem = editing ? s.items.find((i) => i.id === editing) : undefined

  return (
    // One store's view takes on that store's color (buttons, checks, focus rings).
    <div
      data-store-color={store ? s.storeColor.get(store.id) : undefined}
      className={store ? 'store-accent contents' : 'contents'}
    >
      <TopBar
        title="Groceries"
        s={s}
      >
        {s.stores.length > 0 && (
          <div className="mt-2">
            <Segmented
              label="Show the list for"
              options={[
                { id: '', label: 'All stores' },
                ...s.stores.map((st) => ({ id: st.id, label: st.name, color: s.storeColor.get(st.id) })),
              ]}
              value={storeId ?? ''}
              onChange={(id) => setPref('storeId', id || null)}
            />
          </div>
        )}
        <AddBar s={s} store={store} />
      </TopBar>

      <div className="flex-1 px-2 pb-8">
        {open.length === 0 && done.length === 0 ? (
          <p className="px-2 py-12 text-center text-muted">
            {s.loaded ? 'The list is empty.' : 'Loading…'}
          </p>
        ) : (
          <>
            {toCheck.length > 0 && (
              <section className="mt-2 rounded-xl bg-tag-soft pb-1">
                <SectionTitle>Check at home first ({toCheck.length})</SectionTitle>
                <ul>
                  {toCheck.map((item) => (
                    <CheckRow key={item.id} item={item} onOpen={() => setEditing(item.id)} />
                  ))}
                </ul>
              </section>
            )}

            {lists.map((list) => (
              <div
                key={list.key}
                data-store-color={list.store ? s.storeColor.get(list.store.id) : undefined}
                // Viewing all stores: each store's list is marked by its color down the left edge.
                className={
                  list.title
                    ? `mt-4 rounded-r-xl border-l-[3px] pb-1 ${list.store ? 'border-store bg-store/6' : 'border-line'}`
                    : ''
                }
              >
                {list.title && (
                  <div className="flex items-center gap-2 px-2 pt-2">
                    <h2 className="flex min-w-0 flex-1 items-baseline gap-2 font-condensed text-xl font-semibold text-store">
                      {list.store ? (
                        <button
                          type="button"
                          onClick={() => setPref('storeId', list.store!.id)}
                          className="truncate hover:underline"
                        >
                          {list.title}
                        </button>
                      ) : (
                        list.title
                      )}
                      <span className="font-sans text-sm font-normal text-muted">{list.count}</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() =>
                        clearList(
                          s.items.filter((i) => (itemStores(i, s.store)[0] ?? null) === (list.store?.id ?? null)),
                          list.store?.name ?? null,
                        )
                      }
                      className={subtleButton}
                    >
                      Clear
                    </button>
                  </div>
                )}
                {list.groups.map((g) => (
                  <section key={g.category?.id ?? 'other'}>
                    <SectionTitle>{g.category?.name ?? 'Other'}</SectionTitle>
                    <ul>
                      {g.items.map((item) => (
                        <Row key={item.id} item={item} s={s} showStores={false} onOpen={() => setEditing(item.id)} />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            ))}

            {active.length === 0 && toCheck.length === 0 && (
              <p className="px-2 py-6 text-center text-muted">All done 🎉</p>
            )}
            {hidden > 0 && store && (
              <p className="px-2 pt-4 text-center text-sm text-muted">
                {hidden} {hidden === 1 ? 'item is' : 'items are'} only for other stores.{' '}
                <button type="button" className="underline" onClick={() => setPref('storeId', null)}>
                  Show all
                </button>
              </p>
            )}

            {done.length > 0 && (
              <section className="mt-6">
                <SectionTitle
                  right={
                    <button
                      type="button"
                      onClick={() => {
                        const undo = removeItems(done.map((i) => i.id))
                        showToast(`Cleared ${done.length} ${done.length === 1 ? 'item' : 'items'}`, undo)
                      }}
                      className={subtleButton}
                    >
                      Clear
                    </button>
                  }
                >
                  In the cart ({done.length})
                </SectionTitle>
                <ul>
                  {done.map((item) => (
                    <Row key={item.id} item={item} s={s} showStores={!store} onOpen={() => setEditing(item.id)} />
                  ))}
                </ul>
              </section>
            )}

            {store && visible.length > 0 && (
              <div className="flex justify-center pt-6">
                <button type="button" onClick={() => clearList(visible, store.name)} className={subtleButton}>
                  Clear {store.name}'s list
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {editingItem && <ItemSheet item={editingItem} s={s} onClose={() => setEditing(null)} />}
    </div>
  )
}

/** Take everything off one store's list (to check, to buy and in the cart), with undo. */
function clearList(items: Item[], storeName: string | null) {
  if (!items.length) return
  const undo = removeItems(items.map((i) => i.id))
  const what = `${items.length} ${items.length === 1 ? 'item' : 'items'}`
  showToast(storeName ? `Cleared ${what} from ${storeName}` : `Cleared ${what} with no store`, undo)
}

function Row({
  item,
  s,
  showStores,
  onOpen,
}: {
  item: Item
  s: Snapshot
  showStores: boolean // tag with its store (where rows aren't already under a store heading)
  onOpen: () => void
}) {
  const me = useUser()?.username.toLowerCase()
  const byOther = item.added_by && item.added_by.toLowerCase() !== me ? item.added_by : null
  const stores = showStores ? itemStores(item, s.store).map((id) => s.store.get(id)!.name) : []
  const meta = [item.note, ...stores].filter(Boolean).join(' · ')

  return (
    <li className="group flex items-center gap-1 rounded-lg hover:bg-hover">
      <button
        type="button"
        role="checkbox"
        aria-checked={item.checked}
        aria-label={item.checked ? `Uncheck ${item.name}` : `Check off ${item.name}`}
        onClick={() => setChecked(item.id, !item.checked)}
        className="grid h-11 w-11 shrink-0 place-items-center"
      >
        <span
          className={`grid h-6 w-6 place-items-center rounded-full border-2 ${
            item.checked
              ? 'border-accent bg-accent text-on-accent'
              : 'border-line-strong'
          }`}
        >
          {item.checked && <CheckIcon />}
        </span>
      </button>

      <button type="button" onClick={onOpen} className="min-w-0 flex-1 py-2 text-left">
        <span className="flex items-baseline gap-2">
          <span className={`truncate ${item.checked ? 'text-faint line-through' : ''}`}>{item.name}</span>
          {byOther && <span className="shrink-0 text-xs text-faint">{byOther}</span>}
        </span>
        {meta && <span className="block truncate text-xs text-muted">{meta}</span>}
      </button>

      <button
        type="button"
        aria-label={`Remove ${item.name}`}
        onClick={() => showToast(`Removed ${item.name}`, removeItems([item.id]))}
        className="grid h-11 w-11 shrink-0 place-items-center text-faint hover:text-danger"
      >
        <XIcon />
      </button>
    </li>
  )
}

/** A soft-added item: confirm it's needed, or drop it because it's already at home. */
function CheckRow({ item, onOpen }: { item: Item; onOpen: () => void }) {
  return (
    <li className="flex items-center gap-2 px-2">
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 py-2 text-left">
        <span className="block truncate">{item.name}</span>
        {item.note && <span className="block truncate text-xs text-muted">{item.note}</span>}
      </button>
      <button
        type="button"
        onClick={() => showToast(`${item.name}: already have it`, removeItems([item.id]))}
        className="rounded-lg px-3 py-1.5 text-sm text-muted hover:bg-tag-soft"
      >
        Have it
      </button>
      <button
        type="button"
        onClick={() => confirmNeeded(item.id)}
        className="rounded-lg bg-tag px-3 py-1.5 text-sm font-medium text-on-tag hover:bg-tag/85"
      >
        Need it
      </button>
    </li>
  )
}

function ItemSheet({ item, s, onClose }: { item: Item; s: Snapshot; onClose: () => void }) {
  const [name, setName] = useState(item.name)
  const [note, setNote] = useState(item.note)
  const [categoryId, setCategoryId] = useState(
    item.category_id && s.category.has(item.category_id) ? item.category_id : '',
  )
  const [storeIds, setStoreIds] = useState(itemStores(item, s.store))
  const [needsCheck, setNeedsCheck] = useState(item.needs_check)

  function commit() {
    const fields: Fields<'item'> = {}
    if (name.trim() && name.trim() !== item.name) fields.name = name.trim()
    if (note.trim() !== item.note) fields.note = note.trim()
    if ((categoryId || null) !== item.category_id) fields.category_id = categoryId || null
    if (storeIds.join() !== itemStores(item, s.store).join()) fields.store_ids = storeIds
    if (needsCheck !== item.needs_check) fields.needs_check = needsCheck
    if (Object.keys(fields).length) save('item', item.id, fields)
    onClose()
  }

  function newCategory() {
    const id = addNamed('category', window.prompt('New category') ?? '')
    if (id) setCategoryId(id)
  }

  return (
    <Sheet title={item.name} onClose={commit}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          commit()
        }}
      >
        <div>
          <Label>Name</Label>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={`${inputClass} w-full`} />
        </div>
        <div>
          <Label>Note</Label>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={200}
            placeholder="Quantity, brand…"
            className={`${inputClass} w-full`}
          />
        </div>
        <div>
          <Label>Category</Label>
          <div className="flex gap-2">
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className={`${inputClass} flex-1`}
            >
              <option value="">No category</option>
              {s.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button type="button" onClick={newCategory} className={secondaryButton}>
              New
            </button>
          </div>
          <p className="mt-1 text-xs text-muted">Remembered for next time you add {name.trim() || 'it'}.</p>
        </div>
        {s.stores.length > 0 && (
          <div>
            <Label>Store</Label>
            <RadioChips
              label="Store"
              options={s.stores.map((st) => ({ id: st.id, label: st.name, color: s.storeColor.get(st.id) }))}
              value={storeIds[0] ?? null}
              onChange={(id) => setStoreIds([id])}
            />
          </div>
        )}
        {!item.checked && (
          <Toggle checked={needsCheck} onChange={setNeedsCheck}>
            Check at home before buying
          </Toggle>
        )}
        {item.added_by && <p className="text-xs text-muted">Added by {item.added_by}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              showToast(`Removed ${item.name}`, removeItems([item.id]))
              onClose()
            }}
            className="rounded-lg px-4 py-2 font-medium text-danger hover:bg-danger/10"
          >
            Remove
          </button>
          <div className="flex-1" />
          <button type="submit" className={primaryButton}>
            Done
          </button>
        </div>
      </form>
    </Sheet>
  )
}

interface StoreList {
  key: string
  store: Store | null
  title: string | null // null: no heading (one list only)
  count: number
  groups: Group[]
}

/**
 * One store's list, in its aisle order; or, viewing all stores, a list per store
 * (each in its own aisle order) plus any items with no store yet.
 */
function storeLists(active: Item[], s: Snapshot, viewing: Store | null): StoreList[] {
  const one = (store: Store | null, items: Item[], title: string | null, key: string): StoreList => ({
    key,
    store,
    title,
    count: items.length,
    groups: groupByCategory(items, orderedCategories(s.categories, store), byOrder),
  })
  if (viewing || s.stores.length === 0) return [one(viewing, active, null, 'one')]
  const byStore = new Map<string | null, Item[]>()
  for (const item of active) {
    const key = itemStores(item, s.store)[0] ?? null
    byStore.set(key, [...(byStore.get(key) ?? []), item])
  }
  const out = s.stores.flatMap((st) => {
    const items = byStore.get(st.id)
    return items ? [one(st, items, st.name, st.id)] : []
  })
  const loose = byStore.get(null)
  if (loose) out.push(one(null, loose, 'No store', 'none'))
  return out
}
