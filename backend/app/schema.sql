-- Applied on every startup via executescript(); keep it idempotent.

-- --- items ---------------------------------------------------------------
--
-- Offline-first: ids are UUIDs minted on the client, so items can be created
-- with no connection. Every change bumps `version` to MAX(version)+1; clients
-- pull "everything with version > my cursor". Deletes are tombstones
-- (deleted=1) rather than DELETEs, so they reach devices that were offline.
CREATE TABLE IF NOT EXISTS items (
    id          TEXT    PRIMARY KEY,
    name        TEXT    NOT NULL,
    checked     INTEGER NOT NULL DEFAULT 0,
    sort_order  REAL    NOT NULL DEFAULT 0,
    deleted     INTEGER NOT NULL DEFAULT 0,
    version     INTEGER NOT NULL,
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS items_version ON items(version);
-- Later columns (category_id, store_ids, needs_check, note, created_by) are
-- added in db.py, since CREATE TABLE IF NOT EXISTS won't touch an old table.

-- --- other synced tables ---------------------------------------------------
--
-- Same rules as items: client-minted ids, a shared version counter (the sync
-- cursor covers every table), tombstones instead of DELETE. JSON columns hold
-- small lists that are always replaced whole.

-- Aisles / sections. sort_order is the default walk order; a store can
-- override it with its own category_order.
CREATE TABLE IF NOT EXISTS categories (
    id          TEXT    PRIMARY KEY,
    name        TEXT    NOT NULL,
    sort_order  REAL    NOT NULL DEFAULT 0,
    deleted     INTEGER NOT NULL DEFAULT 0,
    version     INTEGER NOT NULL,
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS categories_version ON categories(version);

CREATE TABLE IF NOT EXISTS stores (
    id              TEXT    PRIMARY KEY,
    name            TEXT    NOT NULL,
    sort_order      REAL    NOT NULL DEFAULT 0,
    category_order  TEXT    NOT NULL DEFAULT '[]',  -- JSON: category ids in aisle order
    -- Later column (color) is added in db.connect().
    deleted         INTEGER NOT NULL DEFAULT 0,
    version         INTEGER NOT NULL,
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS stores_version ON stores(version);

CREATE TABLE IF NOT EXISTS recipes (
    id          TEXT    PRIMARY KEY,
    name        TEXT    NOT NULL,
    ingredients TEXT    NOT NULL DEFAULT '[]',  -- JSON: [{"name": ..., "amount": ...}]
    notes       TEXT    NOT NULL DEFAULT '',
    deleted     INTEGER NOT NULL DEFAULT 0,
    version     INTEGER NOT NULL,
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS recipes_version ON recipes(version);

-- Everything that has ever been put on the list, keyed by normalized name
-- ("whole milk"). The server records items here as they're added, so the app
-- can suggest past items and pre-fill their category. Clients can also create
-- one (to put it in quick-add before it's ever been bought), re-file it, pin it
-- to quick-add, or delete (forget) it; adding the item again revives it.
CREATE TABLE IF NOT EXISTS products (
    id           TEXT    PRIMARY KEY,
    name         TEXT    NOT NULL,
    category_id  TEXT,
    pinned       INTEGER NOT NULL DEFAULT 0,  -- in the quick-add menu
    use_count    INTEGER NOT NULL DEFAULT 0,
    last_used_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted      INTEGER NOT NULL DEFAULT 0,
    version      INTEGER NOT NULL,
    created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS products_version ON products(version);

-- Ops already applied, keyed by the client's op id. A client resends its
-- outbox when a response is lost; this makes the resend a no-op instead of
-- re-applying a stale edit over someone else's newer one. Pruned on startup.
CREATE TABLE IF NOT EXISTS applied_ops (
    op_id      TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Random id minted once per database. Clients send back the epoch their cursor
-- came from; a mismatch (DB reset / restored from a snapshot) means the cursor
-- is meaningless here, so the server sends a full snapshot instead.
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
INSERT OR IGNORE INTO meta (key, value) VALUES ('epoch', lower(hex(randomblob(8))));

-- --- accounts ------------------------------------------------------------
--
-- Everyone shares the one list; accounts are just separate logins. The first
-- account is created with the setup code (APP_PASSWORD); after that, people join
-- through single-use invite links. Session and invite tokens are stored as
-- SHA-256 hashes only (see security.py).

CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- No fixed expiry: a session lives until sign-out, a password change, or a full
-- year without being used (last_used_at slides forward as the app syncs).
CREATE TABLE IF NOT EXISTS sessions (
    token_hash   TEXT    PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
    last_used_at TEXT    NOT NULL DEFAULT (datetime('now')),
    user_agent   TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS invites (
    token_hash TEXT    PRIMARY KEY,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT    NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT    NOT NULL,
    used_at    TEXT,
    used_by    INTEGER REFERENCES users(id) ON DELETE SET NULL
);
