/**
 * Store colors. A store saves a palette key; src/index.css turns the key into
 * an actual color for each theme (via data-store-color="<key>").
 */
import type { Store } from './types'

export const STORE_COLORS = [
  { id: 'tomato', label: 'Tomato' },
  { id: 'carrot', label: 'Carrot' },
  { id: 'basil', label: 'Basil' },
  { id: 'teal', label: 'Teal' },
  { id: 'blueberry', label: 'Blueberry' },
  { id: 'plum', label: 'Plum' },
  { id: 'beet', label: 'Beet' },
  { id: 'slate', label: 'Slate' },
] as const

export type StoreColor = (typeof STORE_COLORS)[number]['id']

/**
 * The order stores get colors in when nobody has picked one: each next color
 * is as far as possible from the ones before, so the first few stores are easy
 * to tell apart (the picker still shows the palette in hue order).
 */
const AUTO_ORDER: readonly StoreColor[] = ['blueberry', 'tomato', 'basil', 'plum', 'carrot', 'teal', 'beet', 'slate']

const KEYS: readonly string[] = STORE_COLORS.map((c) => c.id)
const isKey = (c: string): c is StoreColor => KEYS.includes(c)

/**
 * Every store's color. Stores that haven't chosen one (made before colors
 * existed, or saved with a key this version doesn't know) take the first
 * unused key in list order, so every device works out the same answer without
 * writing anything. Past eight stores, keys repeat.
 */
export function storeColors(stores: Store[]): Map<string, StoreColor> {
  const out = new Map<string, StoreColor>()
  const used = new Set<StoreColor>()
  for (const st of stores) {
    if (isKey(st.color)) {
      out.set(st.id, st.color)
      used.add(st.color)
    }
  }
  let i = 0
  for (const st of stores) {
    if (out.has(st.id)) continue
    const free = AUTO_ORDER.find((c) => !used.has(c)) ?? AUTO_ORDER[i++ % AUTO_ORDER.length]
    out.set(st.id, free)
    used.add(free)
  }
  return out
}

/** The color a new store should get: the first one no existing store shows. */
export function nextStoreColor(stores: Store[]): StoreColor {
  const shown = new Set(storeColors(stores).values())
  return AUTO_ORDER.find((c) => !shown.has(c)) ?? AUTO_ORDER[stores.length % AUTO_ORDER.length]
}
