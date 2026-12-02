from __future__ import annotations

import asyncio
from pathlib import Path

import aiosqlite
from fastapi import Request

from .config import DB_PATH

_SCHEMA = (Path(__file__).resolve().parent / "schema.sql").read_text()

_PRAGMAS = (
    "PRAGMA journal_mode=WAL",     # readers don't block writers
    "PRAGMA busy_timeout=5000",    # wait instead of raising "database is locked"
    "PRAGMA synchronous=NORMAL",
    "PRAGMA foreign_keys=ON",
)

# One process, one aiosqlite connection: every multi-statement write takes this
# lock, or two requests could interleave statements inside one transaction (and
# one's commit would commit the other's half-finished work).
write_lock = asyncio.Lock()


async def _add_column(db: aiosqlite.Connection, table: str, column: str, decl: str) -> None:
    """ALTER TABLE ... ADD COLUMN, but only if it's missing (schema.sql can't express that)."""
    async with db.execute(f"PRAGMA table_info({table})") as cur:
        if any(row[1] == column for row in await cur.fetchall()):
            return
    await db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {decl}")


async def connect() -> aiosqlite.Connection:
    """Open the SQLite database, apply pragmas, ensure the schema exists."""
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    db = await aiosqlite.connect(DB_PATH)
    db.row_factory = aiosqlite.Row
    for pragma in _PRAGMAS:
        await db.execute(pragma)
    await db.executescript(_SCHEMA)
    # Columns added after a table first shipped:
    await _add_column(db, "items", "created_by", "INTEGER REFERENCES users(id) ON DELETE SET NULL")
    await _add_column(db, "items", "category_id", "TEXT")
    await _add_column(db, "items", "store_ids", "TEXT NOT NULL DEFAULT '[]'")
    await _add_column(db, "items", "needs_check", "INTEGER NOT NULL DEFAULT 0")
    await _add_column(db, "items", "note", "TEXT NOT NULL DEFAULT ''")
    await _add_column(db, "products", "pinned", "INTEGER NOT NULL DEFAULT 0")
    await _add_column(db, "stores", "color", "TEXT NOT NULL DEFAULT ''")
    await db.commit()
    from .sync import seed  # sync imports this module

    await seed(db)
    return db


def get_db(request: Request) -> aiosqlite.Connection:
    """FastAPI dependency: the process-wide connection opened in `lifespan`."""
    return request.app.state.db
