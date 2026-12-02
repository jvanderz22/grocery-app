/**
 * First guess at a category for an item the app has never seen. Only used when
 * there's no remembered category; once someone files the item, the server
 * remembers that and this isn't consulted again.
 *
 * Keyed by the starter category names (backend DEFAULT_CATEGORIES), matched
 * case-insensitively; a guess for a category that's been renamed or deleted
 * just doesn't happen.
 */
import { normalize } from './model'
import type { Category } from './types'

const WORDS: Record<string, string> = {}
const PHRASES: [string, string][] = []

function add(category: string, list: string) {
  for (const raw of list.split(',')) {
    const k = raw.trim()
    if (!k) continue
    if (k.includes(' ')) PHRASES.push([k, category])
    else WORDS[k] = category
  }
}

add('produce', `apple, banana, orange, lemon, lime, grape, berry, strawberry, blueberry,
  raspberry, blackberry, cherry, peach, pear, plum, mango, pineapple, melon, watermelon,
  cantaloupe, kiwi, avocado, tomato, potato, onion, garlic, ginger, carrot, celery,
  cucumber, pepper, jalapeno, lettuce, spinach, kale, arugula, cabbage, broccoli,
  cauliflower, zucchini, squash, mushroom, corn, bean sprouts, herb, cilantro, parsley,
  basil, mint, scallion, shallot, leek, asparagus, beet, radish, yam, salad, produce,
  green onion, sweet potato, green beans`)
add('bakery', `bread, bagel, bun, roll, croissant, muffin, tortilla, pita, naan, baguette,
  sourdough, brioche, cake, pie, donut, doughnut, english muffin`)
add('deli', `hummus, salami, prosciutto, pepperoni, deli, rotisserie chicken, deli meat,
  sliced turkey, sliced ham`)
add('meat & seafood', `chicken, beef, pork, steak, bacon, sausage, ham, turkey, lamb,
  salmon, tuna steak, shrimp, fish, cod, tilapia, crab, lobster, scallop, mince, brisket,
  ground beef, ground turkey, hot dog, ribs, meatball`)
add('dairy & eggs', `milk, cheese, butter, yogurt, yoghurt, cream, egg, sour cream,
  cottage cheese, cream cheese, half and half, creamer, mozzarella, cheddar, parmesan,
  feta, ricotta, brie, kefir, ghee`)
add('frozen', `frozen, ice cream, popsicle, frozen pizza, frozen peas, ice`)
add('pantry', `rice, pasta, spaghetti, noodle, flour, sugar, salt, oil, olive oil, vinegar,
  sauce, ketchup, mustard, mayo, mayonnaise, salsa, soup, broth, stock, bean, lentil,
  chickpea, oat, oatmeal, cereal, granola, honey, syrup, maple syrup, jam, jelly,
  peanut butter, nutella, spice, cumin, paprika, cinnamon, oregano, yeast, baking soda,
  baking powder, vanilla, canned, can, tuna, quinoa, couscous, soy sauce, tomato paste,
  tomato sauce, coconut milk, breadcrumbs, cornstarch, black pepper, ground pepper,
  hot sauce, bbq sauce`)
add('snacks', `chip, crisp, cracker, pretzel, popcorn, cookie, candy, chocolate, nut, almond,
  cashew, peanut, pistachio, trail mix, granola bar, snack, gum, jerky`)
add('beverages', `water, sparkling water, juice, soda, pop, coffee, tea, beer, wine, kombucha,
  lemonade, seltzer, energy drink, sports drink, coke, coffee beans, ground coffee`)
add('household', `paper towel, toilet paper, tissue, napkin, trash bag, garbage bag,
  detergent, dish soap, dishwasher, sponge, foil, aluminum foil, plastic wrap, ziploc,
  bleach, cleaner, laundry, battery, light bulb, lightbulb, candle, dryer sheet,
  paper plate, cling film`)
add('personal care', `shampoo, conditioner, soap, body wash, toothpaste, toothbrush, floss,
  deodorant, razor, lotion, sunscreen, tampon, pad, diaper, wipe, vitamin, medicine,
  ibuprofen, tylenol, advil, band aid, bandaid, mouthwash, cotton`)

PHRASES.sort((a, b) => b[0].length - a[0].length) // longest phrase wins

/** Very light plural folding: berries→berry, tomatoes→tomato, eggs→egg. */
function stems(word: string): string[] {
  const out = [word]
  if (word.endsWith('ies')) out.push(word.slice(0, -3) + 'y')
  if (word.endsWith('es')) out.push(word.slice(0, -2))
  if (word.endsWith('s')) out.push(word.slice(0, -1))
  return out
}

function lookup(word: string): string | undefined {
  for (const w of stems(word)) if (WORDS[w]) return WORDS[w]
}

export function guessCategory(name: string, categories: Category[]): string | null {
  const byName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]))
  const text = ` ${normalize(name).replace(/[^a-z0-9 &]/g, ' ').replace(/\s+/g, ' ')} `
  const words = text.trim().split(' ').filter(Boolean)
  // Fold plurals for phrases too ("paper towels" → "paper towel").
  const folded = ` ${words.map((w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w)).join(' ')} `

  let category: string | undefined
  const phrase = PHRASES.find(([p]) => text.includes(` ${p} `) || folded.includes(` ${p} `))
  if (phrase) category = phrase[1]
  // "Frozen …" is about where it lives, whatever the food is.
  else if (words.includes('frozen')) category = 'frozen'
  else {
    // The head noun usually comes last: "chicken broth" is pantry, "orange juice" a beverage.
    for (let i = words.length - 1; i >= 0 && !category; i--) category = lookup(words[i])
  }
  return (category && byName.get(category)) ?? null
}
