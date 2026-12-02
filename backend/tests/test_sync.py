import uuid

from fastapi.testclient import TestClient


def uid() -> str:
    return str(uuid.uuid4())


def upsert(item_id: str, **fields) -> dict:
    return {"id": uid(), "type": "upsert", "item_id": item_id, "fields": fields}


def delete(item_id: str) -> dict:
    return {"id": uid(), "type": "delete", "item_id": item_id}


class Device:
    """A client with its own cursor, like one phone."""

    def __init__(self, client: TestClient):
        self.client = client
        self.cursor = 0
        self.epoch = None
        self.items: dict[str, dict] = {}

    def sync(self, *ops: dict) -> dict:
        res = self.client.post(
            "/api/sync", json={"since": self.cursor, "epoch": self.epoch, "ops": list(ops)}
        )
        assert res.status_code == 200, res.text
        body = res.json()
        if body["full"]:
            self.items = {}
        for it in body["items"]:
            if it["deleted"]:
                self.items.pop(it["id"], None)
            else:
                self.items[it["id"]] = it
        self.cursor, self.epoch = body["cursor"], body["epoch"]
        return body


def test_create_update_delete_roundtrip(client):
    a, b = Device(client), Device(client)
    a.sync()
    b.sync()

    milk = uid()
    a.sync(upsert(milk, name="  Milk ", sort_order=1))
    assert a.items[milk]["name"] == "Milk"
    assert a.items[milk]["checked"] is False

    b.sync()
    assert b.items[milk]["name"] == "Milk"

    b.sync(upsert(milk, checked=True))
    a.sync()
    assert a.items[milk]["checked"] is True

    a.sync(delete(milk))
    b.sync()
    assert milk not in a.items and milk not in b.items


def test_incremental_pull_only_returns_changes(client):
    a = Device(client)
    a.sync()
    eggs, bread = uid(), uid()
    a.sync(upsert(eggs, name="Eggs"), upsert(bread, name="Bread"))
    body = a.sync(upsert(eggs, checked=True))
    assert body["full"] is False
    assert [it["id"] for it in body["items"]] == [eggs]


def test_field_level_merge(client):
    """Two offline devices edit different fields of one item: both edits survive."""
    a, b = Device(client), Device(client)
    item = uid()
    a.sync(upsert(item, name="Apples"))
    b.sync()
    a.sync(upsert(item, checked=True))
    b.sync(upsert(item, name="Green apples"))
    a.sync()
    assert a.items[item]["name"] == "Green apples"
    assert a.items[item]["checked"] is True


def test_resent_op_is_not_reapplied(client):
    """A lost response makes the client resend; the stale op must not clobber newer edits."""
    a, b = Device(client), Device(client)
    item = uid()
    a.sync(upsert(item, name="Cheese"))
    b.sync()

    stale = upsert(item, name="Cheddar")
    a.sync(stale)
    b.sync(upsert(item, name="Gouda"))
    a.sync(stale)  # resend of an op the server already applied
    assert a.items[item]["name"] == "Gouda"


def test_delete_wins_over_later_edit(client):
    a, b = Device(client), Device(client)
    item = uid()
    a.sync(upsert(item, name="Butter"))
    b.sync()
    a.sync(delete(item))
    b.sync(upsert(item, checked=True))  # b was offline and didn't know
    assert item not in b.items


def test_edit_to_unknown_item_is_ignored(client):
    a = Device(client)
    ghost = uid()
    a.sync(upsert(ghost, checked=True))
    assert ghost not in a.items


def test_malformed_ops_are_rejected_not_fatal(client):
    a = Device(client)
    good = uid()
    bad_ops = [
        {"id": "bad-1", "type": "upsert", "item_id": uid(), "fields": {"name": ""}},
        {"id": "bad-2", "type": "explode", "item_id": uid()},
        {"id": "bad-3", "type": "upsert", "item_id": uid(), "fields": {"price": 3}},
    ]
    body = a.sync(*bad_ops, upsert(good, name="Rice"))
    assert sorted(body["rejected"]) == ["bad-1", "bad-2", "bad-3"]
    assert good in a.items


def test_unknown_epoch_gets_full_snapshot(client):
    a = Device(client)
    item = uid()
    a.sync(upsert(item, name="Tea"))
    a.epoch = "some-other-db"
    body = a.sync()
    assert body["full"] is True
    assert item in a.items


def test_cursor_from_future_gets_full_snapshot(client):
    a = Device(client)
    a.sync(upsert(uid(), name="Coffee"))
    a.cursor += 1_000_000
    assert a.sync()["full"] is True


def test_items_record_who_added_them(client):
    a = Device(client)
    item = uid()
    a.sync(upsert(item, name="Oranges"))
    assert a.items[item]["added_by"] == "alice"


def test_sync_requires_a_session(anon):
    assert anon.post("/api/sync", json={}).status_code == 401
