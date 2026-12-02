/**
 * Offline-first data store for everything that syncs: items, categories,
 * stores, recipes and products (the memory of past items).
 *
 * State on the device, persisted to localStorage:
 *   server : every table as of the last successful sync (the server's truth)
 *   outbox : ops made since then, not yet acknowledged by the server
 *   cursor / epoch : where to resume pulling from (see backend/app/sync.py)
 *
 * What the UI shows is `server` with `outbox` replayed on top, so a change is
 * visible the moment it's made, online or not. A sync POSTs the outbox and pulls
 * everything newer than the cursor in one round trip; acknowledged ops leave the
 * outbox and the server's version of those rows replaces the optimistic one.
 * Ops made while a sync is in flight stay queued and go out on the next pass.
 *
 * Multiple tabs share one localStorage entry: every write is immediate, and a
 * tab adopts another tab's write via the `storage` event, so they don't drop
 * each other's queued ops. If two tabs send the same op, the server skips the
 * duplicate by op id.
 */
import { useSyncExternalStore } from 'react'
import { api, ApiError, OfflineError } from './api'
import { auth } from './auth'
import { nextStoreColor, storeColors, type StoreColor } from './colors'
import { guessCategory } from './guess'
import { byOrder, normalize } from './model'
import type {
  Category,
  Entity,
  Fields,
  Ingredient,
  Item,
  Op,
  Product,
  Recipe,
  Rows,
  Store,
  SyncResponse,
  Tables,
} from './types'

const STORAGE_KEY = 'grocery-list:data:v2'
const OLD_STORAGE_KEY = 'grocery-list:data:v1'
const MAX_OPS_PER_REQUEST = 500
const POLL_MS = 15_000 // pick up other devices' changes while the app is open
const DEBOUNCE_MS = 300 // batch quick successive edits into one request

const RESPONSE_KEYS = {
  item: 'items',
  category: 'categories',
  store: 'stores',
  recipe: 'recipes',
  product: 'products',
} as const satisfies Record<Entity, keyof SyncResponse>
const ENTITIES = Object.keys(RESPONSE_KEYS) as Entity[]

interface Persisted {
  epoch: string | null
  cursor: number
  server: Tables
  outbox: Op[]
}

export type Connection = 'online' | 'offline' | 'unknown'

export interface Snapshot {
  items: Item[]
  categories: Category[] // default order
  stores: Store[]
  recipes: Recipe[] // by name
  products: Product[]
  category: Map<string, Category>
  store: Map<string, Store>
  storeColor: Map<string, StoreColor> // every store's color, including ones not chosen yet
  product: Map<string, Product>
  pending: number // queued ops not yet on the server
  connection: Connection
  syncing: boolean
  lastSyncedAt: number | null
  error: string | null
  loaded: boolean // at least one sync has succeeded, or there's cached data
}

// ---------------------------------------------------------------- persistence

function emptyTables(): Tables {
  return { item: {}, category: {}, store: {}, recipe: {}, product: {} }
}

function empty(): Persisted {
  return { epoch: null, cursor: 0, server: emptyTables(), outbox: [] }
}

function load(): Persisted {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return migrateV1()
    const parsed = JSON.parse(raw) as Persisted
    if (typeof parsed.cursor !== 'number' || !Array.isArray(parsed.outbox)) return empty()
    return { ...parsed, server: { ...emptyTables(), ...parsed.server } }
  } catch {
    return empty()
  }
}

/** v1 only had items. Keep its unsent ops; start the cursor over to pull everything. */
function migrateV1(): Persisted {
  const out = empty()
  try {
    const raw = localStorage.getItem(OLD_STORAGE_KEY)
    if (!raw) return out
    const old = JSON.parse(raw) as { outbox?: { item_id: string }[] }
    if (Array.isArray(old.outbox)) {
      out.outbox = old.outbox.map(({ item_id, ...op }) => ({ ...op, entity: 'item', row_id: item_id }) as Op)
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(out))
    localStorage.removeItem(OLD_STORAGE_KEY)
  } catch {
    // unreadable old data: start fresh
  }
  return out
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    // quota / private mode: keep working in memory for this session
  }
}

window.addEventListener('storage', (ev) => {
  if (ev.key !== STORAGE_KEY) return
  data = load()
  changed()
})

// ------------------------------------------------------------------ derivation

/** Values a new row starts with. */
const DEFAULTS: { [E in Entity]: Omit<Rows[E], 'id' | 'name' | 'added_by'> | null } = {
  item: { checked: false, sort_order: 0, category_id: null, store_ids: [], needs_check: false, note: '' },
  category: { sort_order: 0 },
  store: { sort_order: 0, category_order: [], color: '' },
  recipe: { ingredients: [], notes: '' },
  product: { category_id: null, pinned: false, use_count: 0, last_used_at: '' },
}

/** Replay queued ops over the server state. Mirrors the server's rules in sync.py. */
function applyOps(server: Tables, ops: Op[]): Tables {
  const out = { ...server } as Record<Entity, Record<string, { id: string }>>
  const touched = new Set<Entity>()
  for (const op of ops) {
    if (!touched.has(op.entity)) {
      out[op.entity] = { ...out[op.entity] }
      touched.add(op.entity)
    }
    const table = out[op.entity]
    const existing = table[op.row_id]
    if (op.type === 'delete') {
      delete table[op.row_id]
    } else if (existing) {
      table[op.row_id] = { ...existing, ...op.fields }
    } else if (op.fields.name && DEFAULTS[op.entity]) {
      const extra = op.entity === 'item' ? { added_by: auth.user()?.username ?? null } : {}
      table[op.row_id] = { ...DEFAULTS[op.entity], ...extra, ...op.fields, id: op.row_id }
    }
  }
  return out as Tables
}

function build(): Snapshot {
  const t = applyOps(data.server, data.outbox)
  const categories = Object.values(t.category).sort(byOrder)
  const stores = Object.values(t.store).sort(byOrder)
  const products = Object.values(t.product)
  return {
    items: Object.values(t.item).sort(byOrder),
    categories,
    stores,
    recipes: Object.values(t.recipe).sort((a, b) => a.name.localeCompare(b.name)),
    products,
    category: new Map(categories.map((c) => [c.id, c])),
    store: new Map(stores.map((s) => [s.id, s])),
    storeColor: storeColors(stores),
    product: new Map(products.map((p) => [p.id, p])),
    pending: data.outbox.length,
    connection,
    syncing,
    lastSyncedAt,
    error,
    loaded: lastSyncedAt !== null || data.cursor > 0 || data.outbox.length > 0,
  }
}

// Module state. Declared after everything load() and build() use: build()
// runs right here, during module load, and a `const` it reaches that's
// declared further down would still be uninitialized (a crash on launch
// whenever the saved outbox holds an op that creates a row).
let data: Persisted = load()
let connection: Connection = 'unknown'
let syncing = false
let lastSyncedAt: number | null = null
let error: string | null = null
let snapshot: Snapshot = build()
const listeners = new Set<() => void>()

function changed() {
  snapshot = build()
  for (const fn of listeners) fn()
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function useData(): Snapshot {
  return useSyncExternalStore(subscribe, () => snapshot)
}

// --------------------------------------------------------------------- actions

function enqueue(...ops: Op[]) {
  if (!ops.length) return
  data = { ...data, outbox: [...data.outbox, ...ops] }
  persist()
  changed()
  scheduleSync()
}

export const newId = () => crypto.randomUUID()

function upsertOp<E extends Entity>(entity: E, rowId: string, fields: Fields<E>): Op {
  return { id: newId(), type: 'upsert', entity, row_id: rowId, fields }
}

function deleteOp(entity: Entity, rowId: string): Op {
  return { id: newId(), type: 'delete', entity, row_id: rowId }
}

/** Create or edit any row. Creating needs a `name`. */
export function save<E extends Entity>(entity: E, rowId: string, fields: Fields<E>) {
  enqueue(upsertOp(entity, rowId, fields))
}

export function remove(entity: Entity, rowId: string) {
  enqueue(deleteOp(entity, rowId))
}

// --- items

export interface AddOptions {
  storeIds?: string[]
  soft?: boolean // "check at home first"
  categoryId?: string | null // default: what this item was filed under last time
  note?: string // e.g. a quantity; if non-empty, also replaces an existing item's note
}

/**
 * Ops to put something on the list. If it's already there (same name, any case)
 * it isn't duplicated: a checked-off copy comes back, a soft-added one gets
 * confirmed by a firm add.
 */
function addOps(rawName: string, opts: AddOptions, s: Snapshot, sortBase: number): Op[] {
  const name = rawName.trim()
  if (!name) return []
  const key = normalize(name)
  const soft = !!opts.soft
  const existing =
    s.items.find((i) => !i.checked && normalize(i.name) === key) ??
    s.items.find((i) => normalize(i.name) === key)
  if (existing) {
    const fields: Fields<'item'> = {}
    if (existing.checked) {
      fields.checked = false
      fields.needs_check = soft
    } else if (existing.needs_check && !soft) {
      fields.needs_check = false
    }
    // On another store's list: move it to the one it's being added for.
    const stores = existing.store_ids.filter((id) => s.store.has(id))
    const wanted = opts.storeIds ?? []
    if (wanted.length && wanted.join() !== stores.join()) fields.store_ids = wanted
    // A quantity (or recipe amount) given now replaces the old note.
    const note = opts.note?.trim()
    if (note && note !== existing.note) fields.note = note
    return Object.keys(fields).length ? [upsertOp('item', existing.id, fields)] : []
  }
  // Explicit choice, else what it was filed under last time, else a guess from its name.
  let categoryId = opts.categoryId
  if (categoryId === undefined) {
    const remembered = s.product.get(key)?.category_id
    categoryId = remembered && s.category.has(remembered) ? remembered : guessCategory(name, s.categories)
  }
  if (categoryId && !s.category.has(categoryId)) categoryId = null
  return [
    upsertOp('item', newId(), {
      name,
      sort_order: sortBase + 1,
      category_id: categoryId,
      store_ids: opts.storeIds ?? [],
      needs_check: soft,
      note: opts.note?.trim() ?? '',
    }),
  ]
}

function lastSortOrder() {
  return snapshot.items.reduce((m, i) => Math.max(m, i.sort_order), 0)
}

/** Returns false if it was already on the list as asked (nothing changed). */
export function addItem(name: string, opts: AddOptions = {}): boolean {
  const ops = addOps(name, opts, snapshot, lastSortOrder())
  enqueue(...ops)
  return ops.length > 0
}

/** Add several ingredients at once (one sync request). Returns how many changed the list. */
export function addIngredients(
  recipe: Recipe,
  ingredients: Ingredient[],
  opts: Omit<AddOptions, 'note'>,
): number {
  let base = lastSortOrder()
  const seen = new Set<string>()
  const ops = ingredients.flatMap((ing) => {
    const key = normalize(ing.name)
    if (seen.has(key)) return [] // addOps can't see ops it hasn't queued yet
    seen.add(key)
    const note = [ing.amount, recipe.name].filter(Boolean).join(' · ')
    return addOps(ing.name, { ...opts, note }, snapshot, base++)
  })
  enqueue(...ops)
  return ops.length
}

export function setChecked(id: string, checked: boolean) {
  enqueue(upsertOp('item', id, { checked }))
}

/**
 * Take items off the list. Returns an undo that puts copies back. (Deletes are
 * final on the server, so the copies get new ids.)
 */
export function removeItems(ids: string[]): () => void {
  const wanted = new Set(ids)
  const gone = snapshot.items.filter((i) => wanted.has(i.id))
  enqueue(...gone.map((i) => deleteOp('item', i.id)))
  return () =>
    enqueue(
      ...gone.map((i) =>
        upsertOp('item', newId(), {
          name: i.name,
          checked: i.checked,
          sort_order: i.sort_order,
          category_id: i.category_id,
          store_ids: i.store_ids,
          needs_check: i.needs_check,
          note: i.note,
        }),
      ),
    )
}

/** Soft-added item: "Need it" makes it a normal item. ("Have it" is removeItems.) */
export function confirmNeeded(id: string) {
  enqueue(upsertOp('item', id, { needs_check: false }))
}

// --- quick-add

/** Pin something to (or unpin it from) the quick-add menu, remembering it first if it's new. */
export function setQuickAdd(rawName: string, pinned: boolean) {
  const name = rawName.trim()
  if (!name) return
  const key = normalize(name)
  if (snapshot.product.has(key)) save('product', key, { pinned })
  else if (pinned) save('product', key, { name, pinned, category_id: guessCategory(name, snapshot.categories) })
}

// --- categories / stores

/** Add a category or store at the end of the order. Returns its id. */
export function addNamed(entity: 'category' | 'store', rawName: string): string | null {
  const name = rawName.trim()
  if (!name) return null
  const rows: { sort_order: number }[] = entity === 'category' ? snapshot.categories : snapshot.stores
  const last = rows.reduce((m, r) => Math.max(m, r.sort_order), 0)
  const id = newId()
  if (entity === 'store') save('store', id, { name, sort_order: last + 1, color: nextStoreColor(snapshot.stores) })
  else save(entity, id, { name, sort_order: last + 1 })
  return id
}

/** Save a new category order: a store's own aisle order, or the default one. */
export function reorderCategories(storeId: string | null, orderedIds: string[]) {
  if (storeId) {
    enqueue(upsertOp('store', storeId, { category_order: orderedIds }))
    return
  }
  const ops = orderedIds.flatMap((id, i) =>
    snapshot.category.get(id)?.sort_order === i ? [] : [upsertOp('category', id, { sort_order: i })],
  )
  enqueue(...ops)
}

// ------------------------------------------------------------------------ sync

let inFlight = false
let again = false
let debounce: number | undefined

function scheduleSync() {
  window.clearTimeout(debounce)
  debounce = window.setTimeout(() => void syncNow(), DEBOUNCE_MS)
}

export async function syncNow(): Promise<void> {
  if (!auth.header()) return
  if (inFlight) {
    again = true // something changed mid-request; go round once more after it lands
    return
  }
  inFlight = true
  syncing = true
  changed()
  try {
    do {
      again = false
      const sending = data.outbox.slice(0, MAX_OPS_PER_REQUEST)
      const res = await api<SyncResponse>('/api/sync', {
        method: 'POST',
        body: JSON.stringify({ since: data.cursor, epoch: data.epoch, ops: sending }),
      })
      // `data` may have changed while we waited (new ops, another tab): read it fresh.
      const sent = new Set(sending.map((o) => o.id))
      const server = (res.full ? emptyTables() : { ...data.server }) as Record<
        Entity,
        Record<string, unknown>
      >
      for (const entity of ENTITIES) {
        const rows = res[RESPONSE_KEYS[entity]] ?? []
        if (!rows.length) continue
        const table = { ...server[entity] }
        for (const { deleted, version: _v, ...row } of rows) {
          if (deleted) delete table[row.id]
          else table[row.id] = row
        }
        server[entity] = table
      }
      data = {
        epoch: res.epoch,
        cursor: res.cursor,
        server: server as Tables,
        outbox: data.outbox.filter((o) => !sent.has(o.id)),
      }
      persist()
      if (res.rejected.length) console.warn('sync: server rejected ops', res.rejected)
      if (data.outbox.length) again = true
    } while (again)
    connection = 'online'
    lastSyncedAt = Date.now()
    error = null
  } catch (e) {
    if (e instanceof OfflineError) {
      connection = 'offline'
    } else if (e instanceof ApiError && e.status === 401) {
      // api() already signed us out. The outbox is kept and goes out after sign-in.
    } else {
      connection = 'online'
      error = e instanceof Error ? e.message : String(e)
    }
  } finally {
    inFlight = false
    syncing = false
    changed()
  }
}

/**
 * Keep data in sync while signed in: now, whenever the network or the app
 * comes back, and on a slow poll while visible (that's also the offline retry).
 * Returns a cleanup function.
 */
export function startSync(): () => void {
  const visible = () => document.visibilityState === 'visible'
  const onVisible = () => visible() && void syncNow()
  const onOnline = () => void syncNow()
  const onOffline = () => {
    connection = 'offline'
    changed()
  }
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  document.addEventListener('visibilitychange', onVisible)
  const poll = window.setInterval(() => visible() && void syncNow(), POLL_MS)

  // Ask the browser not to evict our data under storage pressure (best effort).
  void navigator.storage?.persist?.()
  void syncNow()

  return () => {
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
    document.removeEventListener('visibilitychange', onVisible)
    window.clearInterval(poll)
    window.clearTimeout(debounce)
  }
}
