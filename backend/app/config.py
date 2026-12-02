from __future__ import annotations

import os
from pathlib import Path

_BASE = Path(__file__).resolve().parent.parent  # backend/

DATA_DIR = Path(os.environ.get("DATA_DIR", str(_BASE / "data")))
DB_PATH = Path(os.environ.get("DB_PATH", str(DATA_DIR / "grocery.db")))
PORT = int(os.environ.get("PORT", "8080"))

# Built frontend (Vite `dist/`), copied to backend/static in the Docker image.
FRONTEND_DIST = Path(os.environ.get("FRONTEND_DIST", str(_BASE / "static")))
