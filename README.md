# grocery-list

Grocery list app. FastAPI + SQLite backend, React (Vite + Tailwind) frontend that
ships as an installable PWA. Deployed to Fly.io as the `basketful` app, using the
same layout as my-radio / ootp-dev: one machine, SQLite on a Fly volume, scales to
zero when idle.

## What it does

- **One shared list**, usable offline. Changes queue on the device and sync when
  there's a connection (see "Data and sync" below).
- **Categories.** Items are grouped by category (Produce, Dairy & Eggs, …; a new
  database starts with 11). A new item's category is what it was filed under last
  time, or else a guess from its name (`frontend/src/guess.ts`). Tap an item to
  change it.
- **Aisle order.** Settings → Categories sets the order groups appear in. Each
  store can have its own order to match how you walk it.
- **Stores.** Each item is on one store's list. The tabs at the top switch
  between all stores (a section per store, each in its own aisle order) and a
  single store's list. On a store's tab, new items go to that store; on "All
  stores", the "For" row picks which store's list they join (one is always
  selected). Adding something that's on another store's list moves it. Items
  from before stores existed have no store and show on every store's list
  until you give them one. "Clear" on a store's heading (or at the bottom of
  its tab) takes everything off that store's list, with an undo.
- **Remembered items.** Everything that has been on the list is remembered,
  with how often it's been added and its last category. The add box is a
  type-ahead over them (arrow keys or tap to pick; Enter completes a prefix
  match). Adding something already on the list doesn't duplicate it.
- **Quantity.** While adding, an optional Qty box sits under the add box.
  Whatever goes in it becomes the item's note, replacing the note if the item
  is already on the list.
- **Quick add.** The ⚡ menu next to the add box lists starred items, grouped in
  aisle order, and stays open so you can tap several. Settings → Items & quick
  add is where you star items (or type a new one), set each item's category,
  and forget items. Nothing starred yet: the menu shows the most-added items.
- **Recipes.** Save ingredients with amounts, then "Add to list" and pick which
  ingredients you need. Ones already on the list start unticked.
- **Check at home first.** "Maybe" (or "Add N to check" from a recipe) puts an
  item in a separate section at the top. "Need it" makes it a normal item and
  "Have it" drops it.

## Data and sync

Everything syncs through one endpoint, `POST /api/sync` (`backend/app/sync.py`).
The client keeps an outbox of field-level ops and a cursor. Each sync sends the
ops and gets back every row changed since the cursor. Five tables sync this way:
`items`, `categories`, `stores`, `recipes` and `products`. They share one version
counter, so one cursor covers them all. Ids are UUIDs minted on the client,
deletes are tombstones, and for the same field the last write wins.

`products` is the remembered-items catalog, keyed by lowercased name. The
server maintains it as items are added and categorized. Clients can only
re-file or forget a product.

Per-device preferences that don't sync (the store you're shopping at) live in
`localStorage` (`frontend/src/prefs.ts`).

## Local dev

Two processes: FastAPI on `:8080`, Vite dev server on `:5173` (proxies `/api` and
`/healthz` to `:8080`).

### Backend

```sh
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8080
pytest
```

The SQLite file is created on first start at `backend/data/grocery.db` (override
with `DATA_DIR` or `DB_PATH`). The schema lives in `backend/app/schema.sql` and is
applied on every startup, so keep it idempotent.

### Frontend

```sh
cd frontend
npm install
npm run dev          # http://localhost:5173
```

To serve the built UI from FastAPI instead (as in prod):

```sh
cd frontend && npm run build     # emits frontend/dist/
cd ../backend
FRONTEND_DIST=../frontend/dist uvicorn app.main:app --port 8080
```

Unknown extension-less paths (e.g. `/lists/3`) fall back to `index.html` so
client-side routes survive a hard refresh; `/api/*` and missing assets still 404.

## PWA / installing on a phone

The same URL works in a browser and as an installed app (`vite-plugin-pwa`
generates the manifest and a service worker that precaches the app shell; API
calls always go to the network).

- **iOS (Safari):** Share → Add to Home Screen.
- **Android (Chrome):** menu → Install app (or the install prompt).
- **Desktop Chrome/Edge:** install icon in the address bar.

Installing needs HTTPS, which Fly provides. Locally, `localhost` counts as secure.
The service worker only exists in the production build (`npm run build` /
`npm run preview`), not in `npm run dev`.

Icons: edit `frontend/public/icon.svg`, then run `npm run generate-pwa-assets`.

## Accounts

Everyone signed in shares the one list; accounts are just separate logins.

- **First run:** with no accounts, the app shows a setup screen that creates the
  first one. It asks for the setup code, `APP_PASSWORD`: the Fly secret
  `deploy_fly.sh` sets from the environment, `.env` or `--app-password`. If
  `APP_PASSWORD` is unset (local dev), setup needs no code.
- **Everyone else** joins through an invite link: account menu (the initial in
  the header) → Invite someone. Links are single-use and expire after 7 days.
- **Sessions** last until sign-out or a password change. A device left unused
  for 365 days gets signed out. Being offline never signs anyone out.
- Changing your password signs out your other devices. 10 failed sign-ins in
  15 minutes for the same IP and username get a 429.
- `/healthz` is public (for Fly's health check). Everything else under `/api`
  needs `Authorization: Bearer <token>`, except `/api/auth/status`,
  `/api/auth/setup`, `/api/auth/login` and `/api/invites/<token>[/accept]`.

Recovery on Fly (`backend/app/manage.py`):

```sh
fly ssh console -C "python -m app.manage users"
fly ssh console -C "python -m app.manage invite"
fly ssh console -t -C "python -m app.manage set-password <username>"   # prompts, so needs -t
```

`set-password` also signs that user out everywhere.

## Deploy

```sh
./deploy_fly.sh
```

Idempotent, so it's safe to rerun on every deploy. On the first run it creates the
app and the `grocery_data` volume (it skips both if they already exist). It pins
the machine count to 1, which SQLite needs (one writer, and Fly volumes don't
replicate), then runs `fly deploy`. Use `--secret KEY=VAL` (repeatable) for secrets.
See `./deploy_fly.sh --help`.

To rename the app, change `app` in `fly.toml` and the `APP_NAME` default in
`deploy_fly.sh`.

Budget backstop (one-time, manual): Fly Dashboard → org → Billing → Spend limits.
