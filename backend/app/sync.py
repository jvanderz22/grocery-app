"""Offline sync: the only write path for list data.

The client keeps an outbox of ops made while offline (or just not yet sent) and
POSTs it here along with its cursor. We apply the ops in order, then return every
row whose version is newer than the cursor, including the ones we just changed
and tombstones for deletes, plus the new cursor.

Several tables sync this way (items, categories, stores, recipes, products). An
op names its table with `entity` (default "item", which is all older clients
send) and its row with `row_id` (older clients call it `item_id`). One version
counter spans every table, so a single cursor covers them all; every row a sync
request changes gets that request's new version.

Ops are field-level, so two devices editing different fields of the same row
both win. For the same field, the last op to reach the server wins. Deletes
are final: later upserts to a tombstoned row are ignored.

Products are the app's memory of past items, keyed by normalized name. The
server records them as a side effect of item writes (see `_remember`). Clients
can also create one (its id must be its normalized name), re-file it, pin it to
the quick-add menu, or forget it.

A malformed op is skipped and reported in `rejected` rather than failing the
whole batch, because a client that can never empty its outbox is stuck forever.
"""
from __future__ import annotations

import json
import re
import uuid
from dataclasses import dataclass
from typing import Annotated, Any, Literal, Union

import aiosqlite
from fastapi import APIRouter, Depends, Request
from pydantic import (
    AliasChoices,
    BaseModel,
    Field,
    StringConstraints,
    TypeAdapter,
    ValidationError,
)

from .db import get_db, write_lock

router = APIRouter(prefix="/api")

NAME_MAX = 200

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=NAME_MAX)]
Id = Annotated[str, Field(min_length=1, max_length=64)]
# Product ids are normalized names, so they can be as long as a name.
RowId = Annotated[str, Field(min_length=1, max_length=256)]


# ------------------------------------------------------------------ the tables


class _Fields(BaseModel):
    model_config = {"extra": "forbid"}


class ItemFields(_Fields):
    name: Name | None = None
    checked: bool | None = None
    sort_order: float | None = None
    category_id: Id | None = None  # explicit null clears it
    store_ids: Annotated[list[Id], Field(max_length=50)] | None = None  # empty: any store
    needs_check: bool | None = None  # soft-added: confirm we don't already have it
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None


class CategoryFields(_Fields):
    name: Name | None = None
    sort_order: float | None = None


class StoreFields(_Fields):
    name: Name | None = None
    sort_order: float | None = None
    category_order: Annotated[list[Id], Field(max_length=500)] | None = None
    # A palette key the client defines (e.g. "tomato"); "" means not chosen yet.
    # Kept as a name rather than a hex value so each theme can render it its own way.
    color: Annotated[str, Field(pattern=r"^[a-z]{0,20}$")] | None = None


class Ingredient(_Fields):
    name: Name
    amount: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] = ""


class RecipeFields(_Fields):
    name: Name | None = None
    ingredients: Annotated[list[Ingredient], Field(max_length=200)] | None = None
    notes: Annotated[str, Field(max_length=20_000)] | None = None


class ProductFields(_Fields):
    name: Name | None = None  # must normalize to the product's id
    category_id: Id | None = None
    pinned: bool | None = None  # in the quick-add menu


@dataclass(frozen=True)
class Table:
    sql: str  # table name
    key: str  # key in SyncResponse
    fields: type[_Fields]
    insertable: bool = True  # clients may create rows (needs a name)
    nullable: frozenset[str] = frozenset()
    json_cols: frozenset[str] = frozenset()
    bool_cols: frozenset[str] = frozenset()


TABLES: dict[str, Table] = {
    "item": Table(
        "items",
        "items",
        ItemFields,
        nullable=frozenset({"category_id"}),
        json_cols=frozenset({"store_ids"}),
        bool_cols=frozenset({"checked", "needs_check"}),
    ),
    "category": Table("categories", "categories", CategoryFields),
    "store": Table("stores", "stores", StoreFields, json_cols=frozenset({"category_order"})),
    "recipe": Table("recipes", "recipes", RecipeFields, json_cols=frozenset({"ingredients"})),
    "product": Table(
        "products",
        "products",
        ProductFields,
        nullable=frozenset({"category_id"}),
        bool_cols=frozenset({"pinned"}),
    ),
}

Entity = Literal["item", "category", "store", "recipe", "product"]
_ROW_ID = Field(validation_alias=AliasChoices("row_id", "item_id"))


# ------------------------------------------------------------------------- ops


class UpsertOp(BaseModel):
    id: Id
    type: Literal["upsert"]
    entity: Entity = "item"
    row_id: RowId = _ROW_ID
    fields: dict[str, Any]


class DeleteOp(BaseModel):
    id: Id
    type: Literal["delete"]
    entity: Entity = "item"
    row_id: RowId = _ROW_ID


_op_adapter: TypeAdapter[UpsertOp | DeleteOp] = TypeAdapter(
    Annotated[Union[UpsertOp, DeleteOp], Field(discriminator="type")]
)


class BadOp(ValueError):
    """Well-formed, but not allowed (e.g. a product id that isn't its name)."""


def _parse(raw: dict[str, Any]) -> tuple[UpsertOp | DeleteOp, dict[str, Any]]:
    """Validate an op and, for upserts, its fields against its table.
    Raises ValidationError or BadOp."""
    op = _op_adapter.validate_python(raw)
    if isinstance(op, DeleteOp):
        return op, {}
    table = TABLES[op.entity]
    fields = table.fields.model_validate(op.fields).model_dump(exclude_unset=True)
    if op.entity == "product" and fields.get("name") and product_id(fields["name"]) != op.row_id:
        raise BadOp("product id must be its normalized name")
    # null means "clear" only where the column allows it; elsewhere it's "unchanged".
    return op, {k: v for k, v in fields.items() if v is not None or k in table.nullable}


# ---------------------------------------------------------------------- models


class _Row(BaseModel):
    id: str
    deleted: bool
    version: int
    created_at: str
    updated_at: str


class Item(_Row):
    name: str
    added_by: str | None  # username; None if that account was deleted
    checked: bool
    sort_order: float
    category_id: str | None
    store_ids: list[str]
    needs_check: bool
    note: str


class Category(_Row):
    name: str
    sort_order: float


class Store(_Row):
    name: str
    sort_order: float
    category_order: list[str]
    color: str


class Recipe(_Row):
    name: str
    ingredients: list[Ingredient]
    notes: str


class Product(_Row):
    name: str
    category_id: str | None
    pinned: bool
    use_count: int
    last_used_at: str


_MODELS: dict[str, type[_Row]] = {
    "item": Item,
    "category": Category,
    "store": Store,
    "recipe": Recipe,
    "product": Product,
}


class SyncRequest(BaseModel):
    since: int = 0
    epoch: str | None = None
    ops: Annotated[list[dict[str, Any]], Field(max_length=1000)] = []


class SyncResponse(BaseModel):
    epoch: str
    cursor: int
    full: bool  # True: the lists are everything; replace local state instead of merging
    items: list[Item]
    categories: list[Category]
    stores: list[Store]
    recipes: list[Recipe]
    products: list[Product]
    rejected: list[str]  # op ids that were malformed and dropped


# --------------------------------------------------------------------- helpers

_NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"

_MAX_VERSION_SQL = "SELECT MAX(v) FROM (" + " UNION ALL ".join(
    f"SELECT COALESCE(MAX(version), 0) AS v FROM {t.sql}" for t in TABLES.values()
) + ")"


async def _epoch(db: aiosqlite.Connection) -> str:
    async with db.execute("SELECT value FROM meta WHERE key = 'epoch'") as cur:
        return (await cur.fetchone())[0]


async def _max_version(db: aiosqlite.Connection) -> int:
    async with db.execute(_MAX_VERSION_SQL) as cur:
        return (await cur.fetchone())[0]


def product_id(name: str) -> str:
    """How items map to products: case- and spacing-insensitive name. Mirrored in the client."""
    return re.sub(r"\s+", " ", name.strip().lower())


async def _remember(
    db: aiosqlite.Connection, name: str, category_id: str | None, version: int, used: bool
) -> None:
    """Record an item in the product catalog. `used`: it was just put on the list.

    A remembered category is only ever replaced, never cleared, by an item
    write; forgetting a product (deleting it) drops its category and count.
    """
    await db.execute(
        f"""
        INSERT INTO products (id, name, category_id, use_count, version)
        VALUES (:id, :name, :category_id, 1, :version)
        ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            category_id = COALESCE(
                excluded.category_id,
                CASE WHEN products.deleted THEN NULL ELSE products.category_id END),
            use_count = CASE WHEN products.deleted THEN 1
                             ELSE products.use_count + :inc END,
            pinned = CASE WHEN products.deleted THEN 0 ELSE products.pinned END,
            last_used_at = CASE WHEN :inc OR products.deleted THEN {_NOW}
                                ELSE products.last_used_at END,
            deleted = 0,
            version = excluded.version,
            updated_at = {_NOW}
        """,
        {
            "id": product_id(name),
            "name": name,
            "category_id": category_id,
            "version": version,
            "inc": int(used),
        },
    )


def _to_db(table: Table, fields: dict[str, Any]) -> dict[str, Any]:
    out = {}
    for col, value in fields.items():
        if col in table.json_cols:
            value = json.dumps(value, separators=(",", ":"))
        elif col in table.bool_cols:
            value = int(value)
        out[col] = value
    return out


async def _apply(
    db: aiosqlite.Connection,
    op: UpsertOp | DeleteOp,
    fields: dict[str, Any],
    version: int,
    user_id: int | None,
) -> bool:
    """Apply one op. Returns True if a row changed."""
    table = TABLES[op.entity]
    async with db.execute(f"SELECT * FROM {table.sql} WHERE id = ?", (op.row_id,)) as cur:
        row = await cur.fetchone()

    if isinstance(op, DeleteOp):
        if row is None or row["deleted"]:
            return False
        await db.execute(
            f"UPDATE {table.sql} SET deleted = 1, version = ?, updated_at = {_NOW} WHERE id = ?",
            (version, op.row_id),
        )
        return True

    cols = _to_db(table, fields)  # column names come from the Fields models only

    if row is not None and row["deleted"] and op.entity == "product" and "name" in cols:
        # Forgotten, now wanted again (e.g. pinned from Settings): start it over.
        await db.execute("DELETE FROM products WHERE id = ?", (op.row_id,))
        row = None

    if row is None:
        if not table.insertable or "name" not in cols:
            return False  # an edit to a row we've never seen; nothing to attach it to
        cols = {**cols, "id": op.row_id, "version": version}
        if op.entity == "item":
            cols["created_by"] = user_id
        await db.execute(
            f"INSERT INTO {table.sql} ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})",
            tuple(cols.values()),
        )
        if op.entity == "item":
            await _remember(db, fields["name"], fields.get("category_id"), version, used=True)
        return True

    if row["deleted"] or not cols:
        return False
    assignments = ", ".join(f"{col} = ?" for col in cols)
    await db.execute(
        f"UPDATE {table.sql} SET {assignments}, version = ?, updated_at = {_NOW} WHERE id = ?",
        (*cols.values(), version, op.row_id),
    )
    if op.entity == "item" and ("name" in fields or fields.get("category_id")):
        await _remember(
            db,
            fields.get("name", row["name"]),
            fields["category_id"] if "category_id" in fields else row["category_id"],
            version,
            used=False,
        )
    return True


def _out(entity: str, row: aiosqlite.Row) -> _Row:
    table = TABLES[entity]
    d = dict(row)
    for col in table.json_cols:
        d[col] = json.loads(d[col])
    return _MODELS[entity].model_validate(d)


# ---------------------------------------------------------------------- routes


@router.post("/sync", response_model=SyncResponse)
async def sync(body: SyncRequest, request: Request, db: aiosqlite.Connection = Depends(get_db)):
    user_id = request.state.user["id"] if request.state.user else None
    rejected: list[str] = []
    async with write_lock:
        epoch = await _epoch(db)
        cursor = await _max_version(db)
        # A cursor from another database (reset / restored) or from the future
        # is meaningless here; treat the client as brand new and send everything.
        full = body.since <= 0 or body.since > cursor or body.epoch != epoch
        version = cursor + 1
        try:
            for raw in body.ops:
                try:
                    op, fields = _parse(raw)
                except (ValidationError, BadOp):
                    rejected.append(str(raw.get("id", "")))
                    continue
                cur = await db.execute(
                    "INSERT OR IGNORE INTO applied_ops (op_id) VALUES (?)", (op.id,)
                )
                if cur.rowcount == 0:
                    continue  # already applied on an earlier, lost-response sync
                if await _apply(db, op, fields, version, user_id):
                    cursor = version
            await db.commit()
        except Exception:
            await db.rollback()
            raise

        out: dict[str, list] = {}
        for entity, table in TABLES.items():
            if entity == "item":
                select = (
                    "SELECT i.*, u.username AS added_by FROM items i "
                    "LEFT JOIN users u ON u.id = i.created_by "
                )
            else:
                select = f"SELECT * FROM {table.sql} i "
            if full:
                query, params = select + "WHERE i.deleted = 0", ()
            else:
                query, params = select + "WHERE i.version > ?", (body.since,)
            async with db.execute(query + " ORDER BY i.version", params) as cur:
                out[table.key] = [_out(entity, r) for r in await cur.fetchall()]

    return SyncResponse(epoch=epoch, cursor=cursor, full=full, rejected=rejected, **out)


# ----------------------------------------------------------------- housekeeping

DEFAULT_CATEGORIES = (
    "Produce",
    "Bakery",
    "Deli",
    "Meat & Seafood",
    "Dairy & Eggs",
    "Frozen",
    "Pantry",
    "Snacks",
    "Beverages",
    "Household",
    "Personal Care",
)


async def seed(db: aiosqlite.Connection) -> None:
    """Startup: give a new database starter categories, and build the product
    catalog from existing items the first time a database has products at all."""
    async with write_lock:
        version = await _max_version(db) + 1
        async with db.execute("SELECT COUNT(*) FROM categories") as cur:
            no_categories = (await cur.fetchone())[0] == 0
        if no_categories:
            await db.executemany(
                "INSERT INTO categories (id, name, sort_order, version) VALUES (?, ?, ?, ?)",
                [(str(uuid.uuid4()), n, i, version) for i, n in enumerate(DEFAULT_CATEGORIES)],
            )
        async with db.execute("SELECT COUNT(*) FROM products") as cur:
            no_products = (await cur.fetchone())[0] == 0
        if no_products:
            async with db.execute(
                "SELECT name, category_id FROM items ORDER BY created_at"
            ) as cur:
                for row in await cur.fetchall():
                    await _remember(db, row["name"], row["category_id"], version, used=True)
        await db.commit()


async def prune_applied_ops(db: aiosqlite.Connection, days: int = 30) -> None:
    """Op ids only need to outlive a client's retry window; drop old ones."""
    async with write_lock:
        await db.execute(
            "DELETE FROM applied_ops WHERE applied_at < datetime('now', ?)", (f"-{days} days",)
        )
        await db.commit()
