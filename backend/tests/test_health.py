from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.main import SPAStaticFiles, app


def test_healthz():
    with TestClient(app) as client:  # context manager runs the lifespan (DB connect)
        res = client.get("/healthz")
        assert res.status_code == 200
        assert res.json() == {"ok": True}


def test_spa_fallback(tmp_path):
    """Client-side routes get index.html; missing assets and API paths still 404."""
    (tmp_path / "index.html").write_text("<!doctype html><title>spa</title>")
    spa = FastAPI()
    spa.mount("/", SPAStaticFiles(directory=str(tmp_path), html=True))
    with TestClient(spa) as client:
        assert "spa" in client.get("/lists/3").text
        assert client.get("/missing.js").status_code == 404
        assert client.get("/api/nope").status_code == 404
