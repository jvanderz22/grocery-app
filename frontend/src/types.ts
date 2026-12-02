export interface Item {
  id: string
  name: string
  checked: boolean
  sort_order: number
  category_id: string | null
  store_ids: string[] // empty: any store
  needs_check: boolean // soft-added: confirm we don't already have it at home
  note: string
  added_by: string | null // username; null if that account was deleted
  created_at?: string
  updated_at?: string
}

export interface Category {
  id: string
  name: string
  sort_order: number
}

export interface Store {
  id: string
  name: string
  sort_order: number
  category_order: string[] // category ids in aisle order; empty: the default order
  color: string // palette key (see colors.ts); '' until chosen
}

export interface Ingredient {
  name: string
  amount: string
}

export interface Recipe {
  id: string
  name: string
  ingredients: Ingredient[]
  notes: string
}

/** Something that has been on the list before. Maintained by the server. */
export interface Product {
  id: string // normalized name, see normalize() in model.ts
  name: string
  category_id: string | null
  pinned: boolean // in the quick-add menu
  use_count: number
  last_used_at: string
}

export interface Rows {
  item: Item
  category: Category
  store: Store
  recipe: Recipe
  product: Product
}
export type Entity = keyof Rows
export type Fields<E extends Entity> = Partial<Omit<Rows[E], 'id'>>
export type Tables = { [E in Entity]: Record<string, Rows[E]> }

/** One queued change. `id` is the op's own id; the server uses it to ignore resends. */
export type Op =
  | { id: string; type: 'upsert'; entity: Entity; row_id: string; fields: Record<string, unknown> }
  | { id: string; type: 'delete'; entity: Entity; row_id: string }

type Synced<T> = T & { deleted: boolean; version: number }

export interface SyncResponse {
  epoch: string
  cursor: number
  full: boolean
  items: Synced<Item>[]
  categories: Synced<Category>[]
  stores: Synced<Store>[]
  recipes: Synced<Recipe>[]
  products: Synced<Product>[]
  rejected: string[]
}
