from __future__ import annotations

import mimetypes
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import db as db_module
from .accounts import SessionAuthMiddleware, prune as prune_accounts
from .accounts import router as accounts_router
from .config import FRONTEND_DIST
from .sync import prune_applied_ops
from .sync import router as sync_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.db = await db_module.connect()
    await prune_applied_ops(app.state.db)
    await prune_accounts(app.state.db)
    try:
        yield
    finally:
        await app.state.db.close()


app = FastAPI(title="grocery-list", version="0.1.0", lifespan=lifespan)
app.add_middleware(SessionAuthMiddleware)
app.include_router(accounts_router)
app.include_router(sync_router)


@app.get("/healthz")
async def healthz(request: Request):
    # Public (Fly's health check can't log in). Touches the DB so the check also
    # catches a missing/broken volume.
    async with request.app.state.db.execute("SELECT 1") as cur:
        await cur.fetchone()
    return {"ok": True}


# --- static SPA (built frontend); absent during API-only local dev ---
# Python's mimetypes doesn't know the PWA manifest extension on every platform.
mimetypes.add_type("application/manifest+json", ".webmanifest")
class SPAStaticFiles(StaticFiles):
    """Serve the built SPA; unknown extension-less paths get index.html so client-side
    routes (e.g. /lists/3) work on a hard refresh or a first visit before the service
    worker is installed. Missing assets (/foo.js) still 404."""

    async def get_response(self, path: str, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            if (
                exc.status_code == 404
                and not path.startswith("api/")
                and "." not in path.rsplit("/", 1)[-1]
            ):
                return await super().get_response("index.html", scope)
            raise


if FRONTEND_DIST.is_dir():
    app.mount("/", SPAStaticFiles(directory=str(FRONTEND_DIST), html=True), name="static")
else:

    @app.get("/")
    async def _no_frontend():
        return {
            "ok": True,
            "note": (
                "Frontend not built. Run `npm --prefix frontend run dev` for the UI "
                "(proxied to this server), or `npm --prefix frontend run build` to bundle it."
            ),
        }
