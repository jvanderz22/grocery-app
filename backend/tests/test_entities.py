"""Categories, stores, recipes and the product catalog, all over /api/sync."""
import uuid

from app import db as db_module
from app.sync import DEFAULT_CATEGORIES


def uid() -> str:
    return str(uuid.uuid4())


def upsert(entity: str, row_id: str, **fields) -> dict:
    return {"id": uid(), "type": "upsert", "entity": entity, "row_id": row_id, "fields": fields}


def delete(entity: str, row_id: str) -> dict:
    return {"id": uid(), "type": "delete", "entity": entity, "row_id": row_id}


KEYS = {"item": "items", "category": "categories", "store": "stores", "recipe": "recipes", "product": "products"}


class Device:
    def __init__(self, client):
        self.client = client
        self.cursor = 0
        self.epoch = None
        self.rows: dict[str, dict[str, dict]] = {k: {} for k in KEYS}

    def sync(self, *ops: dict) -> dict:
        res = self.client.post(
            "/api/sync", json={"since": self.cursor, "epoch": self.epoch, "ops": list(ops)}
        )
        assert res.status_code == 200, res.text
        body = res.json()
        for entity, key in KEYS.items():
            if body["full"]:
                self.rows[entity] = {}
            for row in body[key]:
                if row["deleted"]:
                    self.rows[entity].pop(row["id"], None)
                else:
                    self.rows[entity][row["id"]] = row
        self.cursor, self.epoch = body["cursor"], body["epoch"]
        return body

    def by_name(self, entity: str, name: str) -> dict:
        return next(r for r in self.rows[entity].values() if r["name"] == name)


def test_new_database_has_starter_categories(client):
    a = Device(client)
    a.sync()
    names = [c["name"] for c in sorted(a.rows["category"].values(), key=lambda c: c["sort_order"])]
    assert names == list(DEFAULT_CATEGORIES)


def test_item_category_stores_and_soft_add(client):
    a, b = Device(client), Device(client)
    a.sync()
    dairy = a.by_name("category", "Dairy & Eggs")["id"]
    costco, kroger = uid(), uid()
    milk = uid()
    a.sync(
        upsert("store", costco, name="Costco"),
        upsert("store", kroger, name="Kroger"),
        upsert(
            "item", milk, name="Milk", category_id=dairy, store_ids=[costco, kroger],
            needs_check=True, note="2 gal",
        ),
    )
    b.sync()
    item = b.rows["item"][milk]
    assert item["category_id"] == dairy
    assert item["store_ids"] == [costco, kroger]
    assert item["needs_check"] is True
    assert item["note"] == "2 gal"

    # Confirming the soft-add and clearing the category (explicit null).
    b.sync(upsert("item", milk, needs_check=False, category_id=None))
    assert b.rows["item"][milk]["needs_check"] is False
    assert b.rows["item"][milk]["category_id"] is None


def test_store_category_order_roundtrip(client):
    a = Device(client)
    a.sync()
    cats = [c["id"] for c in a.rows["category"].values()]
    store = uid()
    a.sync(upsert("store", store, name="Aldi", category_order=list(reversed(cats))))
    assert a.rows["store"][store]["category_order"] == list(reversed(cats))


def test_store_color(client):
    a, b = Device(client), Device(client)
    store = uid()
    a.sync(upsert("store", store, name="Aldi"))
    assert a.rows["store"][store]["color"] == ""  # not chosen yet
    a.sync(upsert("store", store, color="tomato"))
    b.sync()
    assert b.rows["store"][store]["color"] == "tomato"


def test_recipes(client):
    a, b = Device(client), Device(client)
    r = uid()
    a.sync(
        upsert(
            "recipe", r, name="Pancakes",
            ingredients=[{"name": "Flour", "amount": "2 cups"}, {"name": "Eggs"}],
            notes="Mix, fry.",
        )
    )
    b.sync()
    assert b.rows["recipe"][r]["ingredients"] == [
        {"name": "Flour", "amount": "2 cups"},
        {"name": "Eggs", "amount": ""},
    ]
    b.sync(delete("recipe", r))
    a.sync()
    assert r not in a.rows["recipe"]


def test_products_remember_items_and_categories(client):
    a = Device(client)
    a.sync()
    produce = a.by_name("category", "Produce")["id"]
    first, second = uid(), uid()
    a.sync(upsert("item", first, name="Bananas"))
    product = a.rows["product"]["bananas"]
    assert product["use_count"] == 1 and product["category_id"] is None

    # Categorizing the item teaches the product its category...
    a.sync(upsert("item", first, category_id=produce))
    assert a.rows["product"]["bananas"]["category_id"] == produce
    assert a.rows["product"]["bananas"]["use_count"] == 1

    # ...and adding it again (any casing) counts another use and keeps the category.
    a.sync(delete("item", first), upsert("item", second, name="  BANANAS "))
    product = a.rows["product"]["bananas"]
    assert product["use_count"] == 2
    assert product["category_id"] == produce
    assert product["name"] == "BANANAS"


def test_forgetting_a_product(client):
    a = Device(client)
    a.sync()
    produce = a.by_name("category", "Produce")["id"]
    a.sync(upsert("item", uid(), name="Kale", category_id=produce))
    a.sync(delete("product", "kale"))
    assert "kale" not in a.rows["product"]

    # Adding it again revives it fresh: count restarts, old category is gone.
    a.sync(upsert("item", uid(), name="Kale"))
    assert a.rows["product"]["kale"]["use_count"] == 1
    assert a.rows["product"]["kale"]["category_id"] is None


def test_quick_add_products(client):
    """Clients can create a product (for quick-add) keyed by its normalized name, and pin it."""
    a, b = Device(client), Device(client)
    a.sync(upsert("product", "caviar", category_id="x"))  # no name: nothing to create
    assert "caviar" not in a.rows["product"]

    body = a.sync(upsert("product", "oat milk", name="Oat  Milk", pinned=True))
    assert body["rejected"] == []
    b.sync()
    p = b.rows["product"]["oat milk"]
    assert p["pinned"] is True and p["use_count"] == 0

    # Buying it counts a use and keeps it pinned; unpinning sticks.
    b.sync(upsert("item", uid(), name="oat milk"))
    assert b.rows["product"]["oat milk"]["use_count"] == 1
    assert b.rows["product"]["oat milk"]["pinned"] is True
    b.sync(upsert("product", "oat milk", pinned=False))
    assert b.rows["product"]["oat milk"]["pinned"] is False


def test_product_id_must_match_name(client):
    a = Device(client)
    body = a.sync(upsert("product", "caviar", name="Salmon roe"))
    assert len(body["rejected"]) == 1
    assert "caviar" not in a.rows["product"]


def test_forgotten_product_can_be_pinned_again(client):
    a = Device(client)
    a.sync(upsert("item", uid(), name="Kale"))
    a.sync(upsert("product", "kale", pinned=True), delete("product", "kale"))
    assert "kale" not in a.rows["product"]
    a.sync(upsert("product", "kale", pinned=True))  # no name: stays forgotten
    assert "kale" not in a.rows["product"]
    a.sync(upsert("product", "kale", name="Kale", pinned=True))
    p = a.rows["product"]["kale"]
    assert p["pinned"] is True and p["use_count"] == 0


def test_rebuying_a_forgotten_product_unpins_it(client):
    a = Device(client)
    a.sync(upsert("product", "tofu", name="Tofu", pinned=True))
    a.sync(delete("product", "tofu"))
    a.sync(upsert("item", uid(), name="Tofu"))
    assert a.rows["product"]["tofu"]["pinned"] is False


def test_fields_are_checked_per_entity(client):
    a = Device(client)
    ops = [
        upsert("store", uid(), name="X", checked=True),  # not a store field
        upsert("store", uid(), name="X", color="#ff0000"),  # a palette key, not a hex value
        upsert("product", "x", use_count=5),  # server-maintained
        upsert("recipe", uid(), name="X", ingredients=[{"name": ""}]),
        upsert("item", uid(), name="   "),
        upsert("widget", uid(), name="X"),
    ]
    body = a.sync(*ops)
    assert sorted(body["rejected"]) == sorted(op["id"] for op in ops)


def test_one_cursor_covers_every_table(client):
    a, b = Device(client), Device(client)
    a.sync()
    b.sync()
    store, recipe = uid(), uid()
    a.sync(upsert("store", store, name="Target"), upsert("recipe", recipe, name="Tacos"))
    body = b.sync()
    assert body["full"] is False
    assert [s["id"] for s in body["stores"]] == [store]
    assert [r["id"] for r in body["recipes"]] == [recipe]
    assert body["items"] == [] and body["categories"] == []


async def test_existing_items_backfill_the_catalog(tmp_path, monkeypatch):
    """A database from before products existed gets its catalog built on startup."""
    import aiosqlite

    path = tmp_path / "old.db"
    async with aiosqlite.connect(path) as raw:
        await raw.execute(
            "CREATE TABLE items (id TEXT PRIMARY KEY, name TEXT NOT NULL, checked INTEGER NOT NULL DEFAULT 0, "
            "sort_order REAL NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL, "
            "created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), "
            "updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')))"
        )
        await raw.executemany(
            "INSERT INTO items (id, name, deleted, version) VALUES (?, ?, ?, ?)",
            [("1", "Eggs", 1, 1), ("2", "eggs", 0, 2), ("3", "Jam", 0, 3)],
        )
        await raw.commit()

    monkeypatch.setattr(db_module, "DB_PATH", path)
    db = await db_module.connect()
    try:
        async with db.execute("SELECT id, use_count, version FROM products ORDER BY id") as cur:
            rows = [tuple(r) for r in await cur.fetchall()]
    finally:
        await db.close()
    assert rows == [("eggs", 2, 4), ("jam", 1, 4)]
