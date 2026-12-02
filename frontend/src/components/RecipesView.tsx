import { useState, type KeyboardEvent } from 'react'
import { normalize } from '../model'
import { usePrefs } from '../prefs'
import { addIngredients, newId, remove, save, useData, type Snapshot } from '../store'
import type { Ingredient, Recipe } from '../types'
import {
  HouseIcon,
  Label,
  RadioChips,
  Sheet,
  TopBar,
  XIcon,
  inputClass,
  primaryButton,
  secondaryButton,
} from './ui'
import { addStoreFor } from './AddBar'

type Open = { mode: 'edit'; id: string | null } | { mode: 'shop'; id: string } | null

export function RecipesView() {
  const s = useData()
  const [open, setOpen] = useState<Open>(null)
  const recipe = open?.id ? s.recipes.find((r) => r.id === open.id) : undefined

  return (
    <>
      <TopBar
        title="Recipes"
        s={s}
        right={
          <button
            type="button"
            onClick={() => setOpen({ mode: 'edit', id: null })}
            className="rounded-full bg-green-600 px-3 py-1 text-xs font-medium text-white hover:bg-green-700"
          >
            New
          </button>
        }
      />
      <div className="flex-1 px-2 pt-2 pb-8">
        {s.recipes.length === 0 ? (
          <p className="px-2 py-12 text-center text-neutral-500">
            No recipes yet. Save one to add all its ingredients to the list in one go.
          </p>
        ) : (
          <ul>
            {s.recipes.map((r) => (
              <li
                key={r.id}
                className="flex items-center gap-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900"
              >
                <button
                  type="button"
                  onClick={() => setOpen({ mode: 'edit', id: r.id })}
                  className="min-w-0 flex-1 px-2 py-2.5 text-left"
                >
                  <span className="block truncate">{r.name}</span>
                  <span className="block truncate text-xs text-neutral-500">
                    {r.ingredients.length
                      ? r.ingredients.map((i) => i.name).join(', ')
                      : 'No ingredients yet'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!r.ingredients.length}
                  onClick={() => setOpen({ mode: 'shop', id: r.id })}
                  className="mr-1 shrink-0 rounded-lg border border-green-600 px-3 py-1.5 text-sm font-medium text-green-700 hover:bg-green-50 disabled:opacity-40 dark:text-green-400 dark:hover:bg-green-950"
                >
                  Add to list
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {open?.mode === 'edit' && (open.id === null || recipe) && (
        <RecipeEditor recipe={recipe ?? null} s={s} onClose={() => setOpen(null)} />
      )}
      {open?.mode === 'shop' && recipe && (
        <AddToList recipe={recipe} s={s} onClose={() => setOpen(null)} />
      )}
    </>
  )
}

function RecipeEditor({ recipe, s, onClose }: { recipe: Recipe | null; s: Snapshot; onClose: () => void }) {
  const [name, setName] = useState(recipe?.name ?? '')
  const [rows, setRows] = useState<Ingredient[]>(
    recipe?.ingredients.length ? recipe.ingredients : [{ name: '', amount: '' }],
  )
  const [notes, setNotes] = useState(recipe?.notes ?? '')

  const setRow = (i: number, patch: Partial<Ingredient>) =>
    setRows((cur) => cur.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  /** Enter in an ingredient row moves on (starting a new row from the last one)
   *  instead of submitting the whole recipe. */
  function nextRow(e: KeyboardEvent<HTMLInputElement>, i: number) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (i === rows.length - 1) {
      if (rows[i].name.trim()) setRows((cur) => [...cur, { name: '', amount: '' }])
    } else {
      const inputs = e.currentTarget.closest('ul')?.querySelectorAll<HTMLInputElement>('li input')
      inputs?.[(i + 1) * 2]?.focus()
    }
  }

  function commit() {
    if (!name.trim()) return
    const ingredients = rows
      .map((r) => ({ name: r.name.trim(), amount: r.amount.trim() }))
      .filter((r) => r.name)
    save('recipe', recipe?.id ?? newId(), { name: name.trim(), ingredients, notes })
    onClose()
  }

  return (
    <Sheet title={recipe ? 'Edit recipe' : 'New recipe'} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          commit()
        }}
      >
        <div>
          <Label>Name</Label>
          <input
            autoFocus={!recipe}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={200}
            placeholder="Weeknight tacos"
            className={`${inputClass} w-full`}
          />
        </div>

        <div>
          <Label>Ingredients</Label>
          <datalist id="past-items">
            {s.products.map((p) => (
              <option key={p.id} value={p.name} />
            ))}
          </datalist>
          <ul className="flex flex-col gap-2">
            {rows.map((r, i) => (
              <li key={i} className="flex gap-2">
                <input
                  value={r.name}
                  onChange={(e) => setRow(i, { name: e.target.value })}
                  onKeyDown={(e) => nextRow(e, i)}
                  list="past-items"
                  maxLength={200}
                  placeholder="Ingredient"
                  autoFocus={i === rows.length - 1 && i > 0 && !r.name}
                  className={`${inputClass} flex-1`}
                />
                <input
                  value={r.amount}
                  onChange={(e) => setRow(i, { amount: e.target.value })}
                  onKeyDown={(e) => nextRow(e, i)}
                  maxLength={100}
                  placeholder="Amount"
                  className={`${inputClass} w-28`}
                />
                <button
                  type="button"
                  aria-label="Remove ingredient"
                  onClick={() => setRows((cur) => cur.filter((_, j) => j !== i))}
                  className="px-1 text-neutral-400 hover:text-red-600"
                >
                  <XIcon />
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setRows((cur) => [...cur, { name: '', amount: '' }])}
            className="mt-2 text-sm font-medium text-green-700 dark:text-green-400"
          >
            + Add ingredient
          </button>
        </div>

        <div>
          <Label>Notes</Label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={4}
            maxLength={20000}
            placeholder="Steps, a link…"
            className={`${inputClass} w-full`}
          />
        </div>

        <div className="flex gap-2">
          {recipe && (
            <button
              type="button"
              onClick={() => {
                if (!window.confirm(`Delete ${recipe.name}?`)) return
                remove('recipe', recipe.id)
                onClose()
              }}
              className="rounded-lg px-4 py-2 font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
            >
              Delete
            </button>
          )}
          <div className="flex-1" />
          <button type="button" onClick={onClose} className={secondaryButton}>
            Cancel
          </button>
          <button type="submit" disabled={!name.trim()} className={primaryButton}>
            Save
          </button>
        </div>
      </form>
    </Sheet>
  )
}

/** Pick which ingredients to put on the list; ones already there start unticked. */
function AddToList({ recipe, s, onClose }: { recipe: Recipe; s: Snapshot; onClose: () => void }) {
  const onList = new Set(s.items.filter((i) => !i.checked).map((i) => normalize(i.name)))
  const [picked, setPicked] = useState(
    () => new Set(recipe.ingredients.flatMap((ing, i) => (onList.has(normalize(ing.name)) ? [] : [i]))),
  )
  const chosen = recipe.ingredients.filter((_, i) => picked.has(i))
  const prefs = usePrefs()
  const [storeId, setStoreId] = useState(() =>
    addStoreFor(s, (prefs.storeId && s.store.get(prefs.storeId)) || null, prefs.addStoreId),
  )

  function go(soft: boolean) {
    addIngredients(recipe, chosen, { soft, storeIds: storeId ? [storeId] : [] })
    onClose()
  }

  return (
    <Sheet title={`Add ${recipe.name}`} onClose={onClose}>
      <ul className="-mx-2 mb-4">
        {recipe.ingredients.map((ing, i) => (
          <li key={i}>
            <label className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-800">
              <input
                type="checkbox"
                checked={picked.has(i)}
                onChange={(e) =>
                  setPicked((cur) => {
                    const next = new Set(cur)
                    if (e.target.checked) next.add(i)
                    else next.delete(i)
                    return next
                  })
                }
                className="h-5 w-5 accent-green-600"
              />
              <span className="min-w-0 flex-1 truncate">
                {ing.name}
                {ing.amount && <span className="text-neutral-500"> · {ing.amount}</span>}
              </span>
              {onList.has(normalize(ing.name)) && (
                <span className="shrink-0 text-xs text-neutral-500">on the list</span>
              )}
            </label>
          </li>
        ))}
      </ul>
      {s.stores.length > 0 && (
        <div className="mb-4">
          <Label>Add to</Label>
          <RadioChips
            label="Add to which store's list"
            options={s.stores.map((st) => ({ id: st.id, label: st.name }))}
            value={storeId}
            onChange={setStoreId}
          />
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          disabled={!chosen.length}
          onClick={() => go(true)}
          title="Put them in “Check at home first” so you can tick off what you already have"
          className="flex items-center gap-1.5 rounded-lg border border-amber-500 px-4 py-2 font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-40 dark:text-amber-400 dark:hover:bg-amber-950"
        >
          <HouseIcon />
          Add {chosen.length} to check
        </button>
        <button type="button" disabled={!chosen.length} onClick={() => go(false)} className={primaryButton}>
          Add {chosen.length}
        </button>
      </div>
    </Sheet>
  )
}
