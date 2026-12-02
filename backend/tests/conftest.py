import os
import tempfile
from pathlib import Path

import pytest

# Point the app at a throwaway DB before app.config is imported.
os.environ["DB_PATH"] = str(Path(tempfile.mkdtemp(prefix="grocery-test-")) / "test.db")
os.environ.pop("APP_PASSWORD", None)

from fastapi.testclient import TestClient  # noqa: E402

from app import accounts  # noqa: E402
from app.config import DB_PATH  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(autouse=True)
def fresh_db():
    """Every test starts with an empty database and no login throttling."""
    for suffix in ("", "-wal", "-shm"):
        Path(f"{DB_PATH}{suffix}").unlink(missing_ok=True)
    accounts._failures.clear()
    yield


@pytest.fixture
def anon():
    with TestClient(app) as c:  # context manager runs the lifespan (DB connect)
        yield c


def bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def client(anon):
    """Signed in as the first account ("alice", created through setup)."""
    res = anon.post("/api/auth/setup", json={"username": "alice", "password": "correct horse"})
    assert res.status_code == 201, res.text
    anon.headers.update(bearer(res.json()["token"]))
    return anon
