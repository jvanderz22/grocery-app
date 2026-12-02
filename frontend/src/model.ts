/** Pure helpers over synced rows: ordering, grouping, suggestions. */
import type { Category, Item, Product, Store } from './types'

/** Case- and spacing-insensitive name; a product's id. Mirrors product_id() in sync.py. */
export function normalize(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function byOrder<T extends { sort_order: number; name: string }>(a: T, b: T) {
  return a.sort_order - b.sort_order || a.name.localeCompare(b.name)
}

/** Categories in walking order for a store (or the default order when none). Categories
 *  the store's order doesn't mention yet (added later) go after the ones it does. */
export function orderedCategories(categories: Category[], store: Store | null): Category[] {
  const base = [...categories].sort(byOrder)
  if (!store?.category_order.length) return base
  const pos = new Map(store.category_order.map((id, i) => [id, i]))
  const n = store.category_order.length
  return base
    .map((c, i) => ({ c, k: pos.get(c.id) ?? n + i }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.c)
}

/** Stores an item is tagged for that still exist; empty means "any store". */
export function itemStores(item: Item, stores: Map<string, Store>): string[] {
  return item.store_ids.filter((id) => stores.has(id))
}

export function availableAt(item: Item, storeId: string | null, stores: Map<string, Store>) {
  if (!storeId) return true
  const ids = itemStores(item, stores)
  return ids.length === 0 || ids.includes(storeId)
}

export interface Group<T = Item> {
  category: Category | null // null: uncategorized ("Other")
  items: T[]
}

/** Rows grouped by category in the given (aisle) order, uncategorized last; empty groups dropped. */
export function groupByCategory<T extends { category_id: string | null; name: string }>(
  rows: T[],
  categories: Category[],
  compare: (a: T, b: T) => number = (a, b) => a.name.localeCompare(b.name),
): Group<T>[] {
  const groups = new Map<string | null, T[]>()
  const known = new Set(categories.map((c) => c.id))
  for (const row of rows) {
    const key = row.category_id && known.has(row.category_id) ? row.category_id : null
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  const out: Group<T>[] = []
  for (const category of categories) {
    const list = groups.get(category.id)
    if (list) out.push({ category, items: list.sort(compare) })
  }
  const other = groups.get(null)
  if (other) out.push({ category: null, items: other.sort(compare) })
  return out
}

/**
 * Past items to offer. With no query: the most-bought ones. With a query: name
 * matches, prefix matches first. Anything already on the list is left out.
 */
export function suggest(
  products: Product[],
  query: string,
  onList: Set<string>,
  limit = query.trim() ? 8 : 12,
): Product[] {
  const q = normalize(query)
  const popular = (a: Product, b: Product) =>
    b.use_count - a.use_count || b.last_used_at.localeCompare(a.last_used_at)
  const pool = products.filter((p) => !onList.has(p.id))
  if (!q) return pool.sort(popular).slice(0, limit)
  const rank = (p: Product) => (p.id.startsWith(q) ? 0 : p.id.includes(` ${q}`) ? 1 : 2)
  return pool
    .filter((p) => p.id.includes(q))
    .sort((a, b) => rank(a) - rank(b) || popular(a, b))
    .slice(0, limit)
}
