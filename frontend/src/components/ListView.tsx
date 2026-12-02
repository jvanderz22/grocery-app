import { useRef, useState, type MouseEvent, type PointerEvent } from 'react'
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
  PencilIcon,
  RadioChips,
  Segmented,
  Toggle,
  SectionTitle,
  Sheet,
  TopBar,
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

  const visible = s.items.filter((i) => availableAt(i, storeId, s.store))
  const toCheck = visible.filter((i) => !i.checked && i.needs_check)
  // Checked items stay where they are (crossed out) until cleared.
  const onList = visible.filter((i) => !i.needs_check || i.checked)
  const left = onList.filter((i) => !i.checked).length
  const checked = onList.filter((i) => i.checked)
  const hidden = s.items.filter((i) => !i.checked).length - toCheck.length - left
  const lists = storeLists(onList, s, store)
  const editingItem = editing ? s.items.find((i) => i.id === editing) : undefined

  return (
    // One store's view takes on that store's color (buttons, checks, focus rings).
    <div
      data-store-color={store ? s.storeColor.get(store.id) : undefined}
      className={store ? 'store-accent contents' : 'contents'}
    >
      {/* Wide screens: the side rail has the store toggle and account, so no header. */}
      <div className="contents lg:hidden">
        <TopBar
          title="Groceries"
          s={s}
          lead={
            s.stores.length > 0 ? (
              <Segmented
                label="Show the list for"
                options={[
                  { id: '', label: 'All' },
                  ...s.stores.map((st) => ({ id: st.id, label: st.name, color: s.storeColor.get(st.id) })),
                ]}
                value={storeId ?? ''}
                onChange={(id) => setPref('storeId', id || null)}
              />
            ) : undefined
          }
        />
      </div>

      <div className="flex-1 px-2 pb-4 lg:max-w-6xl lg:px-5 lg:pb-10">
        {visible.length === 0 ? (
          <p className="px-6 py-16 text-center text-muted">
            {!s.loaded ? (
              'Loading…'
            ) : hidden > 0 && store ? (
              <>
                Nothing on {possessive(store.name)} list.{' '}
                <button type="button" className="underline underline-offset-2" onClick={() => setPref('storeId', null)}>
                  Show all stores
                </button>
              </>
            ) : (
              'Nothing on the list yet. Add what you need below.'
            )}
          </p>
        ) : (
          <>
            {toCheck.length > 0 && (
              <section className="mt-3 rounded-r-xl border-l-[3px] border-tag bg-tag/10 pb-1">
                <SectionTitle>
                  Check at home first <span className="font-normal">{toCheck.length}</span>
                </SectionTitle>
                <ul className="lg:grid lg:grid-cols-2 lg:gap-x-8">
                  {toCheck.map((item) => (
                    <CheckRow key={item.id} item={item} onOpen={() => setEditing(item.id)} />
                  ))}
                </ul>
              </section>
            )}

            {/* Wide screens, all stores: one column per store, side by side. */}
            <div
              className={
                lists.length > 1
                  ? 'lg:mt-3 lg:grid lg:grid-cols-[repeat(auto-fit,minmax(19rem,1fr))] lg:items-start lg:gap-4'
                  : ''
              }
            >
              {lists.map((list) => (
                <section
                  key={list.key}
                  data-store-color={list.store ? s.storeColor.get(list.store.id) : undefined}
                  // Viewing all stores: each store's list is marked by its color down the left edge.
                  className={
                    list.title
                      ? `mt-3 rounded-r-xl border-l-[3px] pb-1 lg:mt-0 ${list.store ? 'border-store bg-store/6' : 'border-line'}`
                      : ''
                  }
                >
                  {list.title && (
                    <div className="flex items-center gap-2 pt-2 pr-1 pl-3">
                      <h2 className="flex min-w-0 flex-1 items-baseline gap-2">
                        {list.store ? (
                          <button
                            type="button"
                            onClick={() => setPref('storeId', list.store!.id)}
                            className="truncate font-condensed text-xl font-semibold text-store hover:underline"
                          >
                            {list.title}
                          </button>
                        ) : (
                          <span className="truncate font-condensed text-xl font-semibold">{list.title}</span>
                        )}
                        <span className="shrink-0 text-sm text-muted">{leftLabel(list.left, list.items.length)}</span>
                      </h2>
                      <button
                        type="button"
                        onClick={() => clearList(list.allItems, list.store?.name ?? null)}
                        className={subtleButton}
                      >
                        Clear list
                      </button>
                    </div>
                  )}
                  {/* Wide screens, one list: its categories flow into columns instead of stretching rows. */}
                  <div className={list.title ? '' : 'lg:columns-2 lg:gap-8 xl:columns-3'}>
                    {list.groups.map((g) => (
                      <div key={g.category?.id ?? 'other'} className="break-inside-avoid">
                        <SectionTitle>{g.category?.name ?? 'Other'}</SectionTitle>
                        <ul>
                          {g.items.map((item) => (
                            <Row key={item.id} item={item} onOpen={() => setEditing(item.id)} />
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                  {list.title && list.items.length > list.left && (
                    <div className="flex justify-end px-1 pt-1">
                      <ClearChecked items={list.items.filter((i) => i.checked)} />
                    </div>
                  )}
                </section>
              ))}
            </div>

            {left === 0 && toCheck.length === 0 && checked.length > 0 && (
              <p className="px-2 pt-8 text-center text-muted">Everything's checked off.</p>
            )}
            {hidden > 0 && store && (
              <p className="px-2 pt-6 text-center text-sm text-muted">
                {hidden} more {hidden === 1 ? 'item is' : 'items are'} on other stores' lists.{' '}
                <button type="button" className="underline underline-offset-2" onClick={() => setPref('storeId', null)}>
                  Show all
                </button>
              </p>
            )}

            {/* One list on screen: its clear actions go at the bottom. */}
            {!lists.some((l) => l.title) && (
              <div className="flex flex-wrap justify-center gap-2 pt-6">
                {checked.length > 0 && <ClearChecked items={checked} />}
                {store && (
                  <button type="button" onClick={() => clearList(visible, store.name)} className={subtleButton}>
                    Clear {possessive(store.name)} list
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>

      <AddBar s={s} store={store} />

      {editingItem && <ItemSheet item={editingItem} s={s} onClose={() => setEditing(null)} />}
    </div>
  )
}

/** "Costco's", but "Trader Joe's" (not "Trader Joe's's"). */
function possessive(name: string) {
  return /['’]s$/i.test(name) || /s['’]$/i.test(name) ? name : `${name}'s`
}

function leftLabel(left: number, total: number) {
  if (left === total) return String(total)
  return left === 0 ? 'all checked' : `${left} left`
}

function ClearChecked({ items }: { items: Item[] }) {
  if (!items.length) return null
  return (
    <button
      type="button"
      onClick={() => {
        const undo = removeItems(items.map((i) => i.id))
        showToast(`Cleared ${items.length} checked ${items.length === 1 ? 'item' : 'items'}`, undo)
      }}
      className={subtleButton}
    >
      Clear {items.length} checked
    </button>
  )
}

/** Take everything off one store's list (to check, to buy and checked), with undo. */
function clearList(items: Item[], storeName: string | null) {
  if (!items.length) return
  const undo = removeItems(items.map((i) => i.id))
  const what = `${items.length} ${items.length === 1 ? 'item' : 'items'}`
  showToast(storeName ? `Cleared ${what} from ${storeName}` : `Cleared ${what} with no store`, undo)
}

function removeOne(item: Item) {
  showToast(`Removed ${item.name}`, removeItems([item.id]))
}

/** How far left (px) a row has to be swiped to remove it. */
const SWIPE_REMOVE_PX = 96

/**
 * One item. Tap anywhere to check it off (it's crossed out where it is); the
 * pencil opens the item sheet; swipe left (touch) or Delete (keyboard) removes it.
 */
function Row({ item, onOpen }: { item: Item; onOpen: () => void }) {
  const me = useUser()?.username.toLowerCase()
  const byOther = item.added_by && item.added_by.toLowerCase() !== me ? item.added_by : null
  const swipe = useSwipeToRemove(() => removeOne(item))

  return (
    <li
      className="relative touch-pan-y overflow-hidden rounded-lg"
      onPointerDown={swipe.onPointerDown}
      onPointerMove={swipe.onPointerMove}
      onPointerUp={swipe.onPointerEnd}
      onPointerCancel={swipe.onPointerEnd}
      onClickCapture={swipe.onClickCapture}
    >
      {swipe.dx < 0 && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 flex items-center justify-end rounded-lg px-4 text-sm font-medium text-white ${
            swipe.dx <= -SWIPE_REMOVE_PX ? 'bg-danger' : 'bg-danger/70'
          }`}
        >
          Remove
        </div>
      )}
      <div
        className={`relative flex items-center rounded-lg ${
          swipe.dx < 0 ? 'bg-surface shadow-sm' : 'transition-transform duration-150 hover:bg-ink/5'
        }`}
        style={swipe.dx ? { transform: `translateX(${swipe.dx}px)` } : undefined}
      >
        <button
          type="button"
          role="checkbox"
          aria-checked={item.checked}
          onClick={() => {
            setChecked(item.id, !item.checked)
            if (!item.checked) navigator.vibrate?.(8)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Delete' || e.key === 'Backspace') {
              e.preventDefault()
              removeOne(item)
            }
          }}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg py-2 pl-2 text-left"
        >
          <span
            className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition-colors duration-150 ${
              item.checked ? 'border-store bg-store text-on-store' : 'border-line-strong'
            }`}
          >
            {item.checked && <CheckIcon />}
          </span>
          <span className="min-w-0 flex-1 truncate">
            <span className="strike" data-on={item.checked}>
              {item.name}
            </span>
            {byOther && <span className="ml-2 text-xs text-muted">{byOther}</span>}
          </span>
          {item.note && (
            <span className={`max-w-[40%] shrink-0 truncate text-sm ${item.checked ? 'text-faint' : 'text-muted'}`}>
              {item.note}
            </span>
          )}
        </button>
        <button
          type="button"
          aria-label={`Edit ${item.name}`}
          onClick={onOpen}
          className="grid h-12 w-11 shrink-0 place-items-center text-faint hover:text-ink"
        >
          <PencilIcon />
        </button>
      </div>
    </li>
  )
}

/**
 * Horizontal swipe on touch: follows the finger leftward and calls `onRemove`
 * past SWIPE_REMOVE_PX. Vertical movement is left to scrolling (touch-pan-y),
 * and the tap that ends a swipe doesn't also toggle the row.
 */
function useSwipeToRemove(onRemove: () => void) {
  const [dx, setDx] = useState(0)
  const start = useRef<{ x: number; y: number; swiping: boolean } | null>(null)
  const swiped = useRef(false)

  return {
    dx,
    onPointerDown(e: PointerEvent) {
      if (e.pointerType === 'mouse') return
      start.current = { x: e.clientX, y: e.clientY, swiping: false }
    },
    onPointerMove(e: PointerEvent) {
      const st = start.current
      if (!st) return
      const mx = e.clientX - st.x
      const my = e.clientY - st.y
      if (!st.swiping) {
        if (Math.abs(mx) < 10 && Math.abs(my) < 10) return
        if (mx >= 0 || Math.abs(my) > Math.abs(mx)) {
          start.current = null // a scroll, or a rightward drag: not ours
          return
        }
        st.swiping = true
        e.currentTarget.setPointerCapture(e.pointerId)
      }
      setDx(Math.min(0, mx))
    },
    onPointerEnd() {
      const st = start.current
      start.current = null
      if (!st?.swiping) return
      swiped.current = true
      if (dx <= -SWIPE_REMOVE_PX) onRemove()
      setDx(0)
    },
    onClickCapture(e: MouseEvent) {
      if (!swiped.current) return
      swiped.current = false
      e.preventDefault()
      e.stopPropagation()
    },
  }
}

/** A soft-added item: confirm it's needed, or drop it because it's already at home. */
function CheckRow({ item, onOpen }: { item: Item; onOpen: () => void }) {
  return (
    <li className="flex items-center gap-2 pr-1 pl-2">
      <button type="button" onClick={onOpen} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left">
        <span className="min-w-0 flex-1 truncate">{item.name}</span>
        {item.note && <span className="max-w-[40%] shrink-0 truncate text-sm text-muted">{item.note}</span>}
      </button>
      <div
        role="group"
        aria-label={`${item.name}: already have it, or need it?`}
        className="flex shrink-0 overflow-hidden rounded-full border border-tag-strong text-sm font-medium"
      >
        <button
          type="button"
          onClick={() => showToast(`${item.name}: already have it`, removeItems([item.id]))}
          className="px-3 py-1.5 text-tag-ink hover:bg-tag/20"
        >
          Have it
        </button>
        <button
          type="button"
          onClick={() => confirmNeeded(item.id)}
          className="bg-tag px-3 py-1.5 text-on-tag hover:bg-tag/85"
        >
          Need it
        </button>
      </div>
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

  // "New" turns the category row into a small inline form.
  const [newCat, setNewCat] = useState<string | null>(null)
  function addCategory() {
    const id = addNamed('category', newCat ?? '')
    if (id) setCategoryId(id)
    setNewCat(null)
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
          {newCat === null ? (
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
              <button type="button" onClick={() => setNewCat('')} className={secondaryButton}>
                New
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <input
                autoFocus
                value={newCat}
                onChange={(e) => setNewCat(e.target.value)}
                onKeyDown={(e) => {
                  // Enter adds the category rather than submitting the sheet.
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addCategory()
                  } else if (e.key === 'Escape') {
                    e.stopPropagation()
                    setNewCat(null)
                  }
                }}
                maxLength={200}
                placeholder="New category"
                aria-label="New category name"
                className={`${inputClass} flex-1`}
              />
              <button type="button" onClick={() => setNewCat(null)} className={secondaryButton}>
                Cancel
              </button>
              <button type="button" disabled={!newCat.trim()} onClick={addCategory} className={primaryButton}>
                Add
              </button>
            </div>
          )}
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
  items: Item[] // on the list (checked or not), not counting "check at home"
  allItems: Item[] // everything "Clear list" takes off, "check at home" included
  left: number // not checked yet
  groups: Group[]
}

/**
 * One store's list, in its aisle order; or, viewing all stores, a list per store
 * (each in its own aisle order) plus any items with no store yet.
 */
function storeLists(onList: Item[], s: Snapshot, viewing: Store | null): StoreList[] {
  const one = (store: Store | null, items: Item[], title: string | null, key: string): StoreList => ({
    key,
    store,
    title,
    items,
    allItems: s.items.filter((i) => (itemStores(i, s.store)[0] ?? null) === (store?.id ?? null)),
    left: items.filter((i) => !i.checked).length,
    groups: groupByCategory(items, orderedCategories(s.categories, store), byOrder),
  })
  if (viewing || s.stores.length === 0) return onList.length ? [one(viewing, onList, null, 'one')] : []
  const byStore = new Map<string | null, Item[]>()
  for (const item of onList) {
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
