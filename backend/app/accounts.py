"""Accounts: sign-in, long-lived sessions, invites.

Everything under /api needs a session (`Authorization: Bearer <token>`) except
the handful of PUBLIC_PATHS that let someone get one. Sessions don't have a
fixed expiry: they last until sign-out, a password change, or SESSION_IDLE_DAYS
without use. Being offline never signs anyone out, since nothing is checked
until the app talks to the server again.

Bootstrap: while no accounts exist, POST /api/auth/setup creates the first one,
gated by the setup code in APP_PASSWORD (left open when that's unset, for local
dev; the deploy script refuses to run without it). After that, people join via
single-use invite links that any signed-in user can create.
"""
from __future__ import annotations

import hmac
import os
import re
import time
from collections import defaultdict, deque
from typing import Annotated

import aiosqlite
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field, field_validator
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from .db import get_db, write_lock
from .security import (
    DUMMY_HASH,
    hash_password,
    new_token,
    token_hash,
    verify_password,
)

router = APIRouter(prefix="/api")

SESSION_IDLE_DAYS = 365
TOUCH_EVERY_SECONDS = 3600  # don't write last_used_at on every 15 s poll
INVITE_DAYS = 7
PASSWORD_MIN = 8

PUBLIC_PATHS = {
    "/api/auth/status",
    "/api/auth/setup",
    "/api/auth/login",
}
PUBLIC_PREFIXES = ("/api/invites/",)  # GET to preview, POST .../accept to join


def setup_code() -> str:
    return os.environ.get("APP_PASSWORD", "")


# ------------------------------------------------------------------ middleware


def _is_public(request: Request) -> bool:
    path = request.url.path
    if not path.startswith("/api") or request.method == "OPTIONS":
        return True  # SPA shell, static assets, /healthz, CORS preflight
    if path in PUBLIC_PATHS:
        return True
    # Viewing / accepting an invite is public; creating one (POST /api/invites) isn't.
    return path.startswith(PUBLIC_PREFIXES)


async def _session_user(db: aiosqlite.Connection, token: str, user_agent: str | None):
    th = token_hash(token)
    async with db.execute(
        """
        SELECT u.id, u.username,
               (julianday('now') - julianday(s.last_used_at)) * 86400 AS idle_seconds
        FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?
        """,
        (th,),
    ) as cur:
        row = await cur.fetchone()
    if row is None:
        return None
    if row["idle_seconds"] > SESSION_IDLE_DAYS * 86400:
        async with write_lock:
            await db.execute("DELETE FROM sessions WHERE token_hash = ?", (th,))
            await db.commit()
        return None
    if row["idle_seconds"] > TOUCH_EVERY_SECONDS:
        async with write_lock:
            await db.execute(
                "UPDATE sessions SET last_used_at = datetime('now'), user_agent = ? "
                "WHERE token_hash = ?",
                (user_agent, th),
            )
            await db.commit()
    return {"id": row["id"], "username": row["username"]}


def _bearer(request: Request) -> str | None:
    header = request.headers.get("authorization", "")
    if header[:7].lower() == "bearer " and header[7:].strip():
        return header[7:].strip()
    return None


class SessionAuthMiddleware(BaseHTTPMiddleware):
    """Deny-by-default for /api: attach request.state.user or answer 401."""

    async def dispatch(self, request, call_next):
        request.state.user = None
        token = _bearer(request)
        if token:
            request.state.user = await _session_user(
                request.app.state.db, token, request.headers.get("user-agent")
            )
        if request.state.user is None and not _is_public(request):
            # No WWW-Authenticate header: the SPA owns the sign-in UI.
            return JSONResponse({"detail": "Authentication required"}, status_code=401)
        return await call_next(request)


def current_user(request: Request) -> dict:
    user = request.state.user
    if user is None:  # unreachable behind the middleware; belt and braces
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Authentication required")
    return user


# ----------------------------------------------------------- brute-force guard

_FAIL_WINDOW = 15 * 60
_FAIL_LIMIT = 10
_failures: dict[str, deque[float]] = defaultdict(deque)


def _throttle_key(request: Request, username: str) -> str:
    # Fly puts the real client address here; fall back to the socket peer locally.
    ip = request.headers.get("fly-client-ip") or (request.client.host if request.client else "?")
    return f"{ip}|{username.lower()}"


def _check_throttle(key: str) -> None:
    q = _failures[key]
    now = time.monotonic()
    while q and now - q[0] > _FAIL_WINDOW:
        q.popleft()
    if len(q) >= _FAIL_LIMIT:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Try again in a few minutes."
        )


def _record_failure(key: str) -> None:
    _failures[key].append(time.monotonic())


# ---------------------------------------------------------------------- models

_USERNAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$")


class Credentials(BaseModel):
    username: Annotated[str, Field(max_length=40)]
    password: Annotated[str, Field(max_length=200)]


class NewAccount(BaseModel):
    username: str
    password: Annotated[str, Field(min_length=PASSWORD_MIN, max_length=200)]

    @field_validator("username")
    @classmethod
    def _username(cls, v: str) -> str:
        v = v.strip()
        if not _USERNAME_RE.match(v):
            raise ValueError(
                "1-40 characters: letters, numbers, spaces, '.', '_' or '-', "
                "starting with a letter or number"
            )
        return v


class SetupRequest(NewAccount):
    setup_code: str = ""


class PasswordChange(BaseModel):
    current_password: Annotated[str, Field(max_length=200)]
    new_password: Annotated[str, Field(min_length=PASSWORD_MIN, max_length=200)]


class User(BaseModel):
    id: int
    username: str


class SessionOut(BaseModel):
    token: str
    user: User


# ---------------------------------------------------------------------- helpers


async def _user_count(db: aiosqlite.Connection) -> int:
    async with db.execute("SELECT COUNT(*) FROM users") as cur:
        return (await cur.fetchone())[0]


async def _start_session(db: aiosqlite.Connection, user_id: int, request: Request) -> str:
    """Insert a session row. Caller holds write_lock and commits."""
    token = new_token()
    await db.execute(
        "INSERT INTO sessions (token_hash, user_id, user_agent) VALUES (?, ?, ?)",
        (token_hash(token), user_id, request.headers.get("user-agent")),
    )
    return token


async def _create_user(db: aiosqlite.Connection, username: str, password: str) -> int:
    """Insert a user. Caller holds write_lock and commits."""
    pw_hash = await hash_password(password)
    try:
        cur = await db.execute(
            "INSERT INTO users (username, password_hash) VALUES (?, ?)", (username, pw_hash)
        )
    except aiosqlite.IntegrityError:
        raise HTTPException(status.HTTP_409_CONFLICT, "That username is taken.")
    return cur.lastrowid


# ---------------------------------------------------------------------- routes


@router.get("/auth/status")
async def auth_status(request: Request, db: aiosqlite.Connection = Depends(get_db)):
    """Public. Tells the sign-in screen whether to show first-time setup."""
    needs_setup = await _user_count(db) == 0
    return {
        "needs_setup": needs_setup,
        "setup_code_required": needs_setup and bool(setup_code()),
        "user": request.state.user,
    }


@router.post("/auth/setup", response_model=SessionOut, status_code=201)
async def setup(body: SetupRequest, request: Request, db: aiosqlite.Connection = Depends(get_db)):
    """Create the very first account. Closed for good once any account exists."""
    key = _throttle_key(request, "__setup__")
    _check_throttle(key)
    expected = setup_code()
    if expected and not hmac.compare_digest(body.setup_code.encode(), expected.encode()):
        _record_failure(key)
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Incorrect setup code.")
    async with write_lock:
        if await _user_count(db) > 0:
            raise HTTPException(status.HTTP_409_CONFLICT, "Setup is already done. Sign in instead.")
        user_id = await _create_user(db, body.username, body.password)
        token = await _start_session(db, user_id, request)
        await db.commit()
    return SessionOut(token=token, user=User(id=user_id, username=body.username))


@router.post("/auth/login", response_model=SessionOut)
async def login(body: Credentials, request: Request, db: aiosqlite.Connection = Depends(get_db)):
    username = body.username.strip()
    key = _throttle_key(request, username)
    _check_throttle(key)
    async with db.execute(
        "SELECT id, username, password_hash FROM users WHERE username = ?", (username,)
    ) as cur:
        row = await cur.fetchone()
    ok = await verify_password(body.password, row["password_hash"] if row else DUMMY_HASH)
    if not (row and ok):
        _record_failure(key)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect username or password.")
    async with write_lock:
        token = await _start_session(db, row["id"], request)
        await db.commit()
    return SessionOut(token=token, user=User(id=row["id"], username=row["username"]))


@router.get("/auth/me", response_model=User)
async def me(user: dict = Depends(current_user)):
    return User(**user)


@router.post("/auth/logout", status_code=204)
async def logout(request: Request, db: aiosqlite.Connection = Depends(get_db)):
    token = _bearer(request)
    if token:
        async with write_lock:
            await db.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash(token),))
            await db.commit()


@router.post("/auth/password", status_code=204)
async def change_password(
    body: PasswordChange,
    request: Request,
    user: dict = Depends(current_user),
    db: aiosqlite.Connection = Depends(get_db),
):
    """Change your password. Signs out your other devices; this one stays signed in."""
    async with db.execute("SELECT password_hash FROM users WHERE id = ?", (user["id"],)) as cur:
        row = await cur.fetchone()
    if not await verify_password(body.current_password, row["password_hash"]):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Current password is incorrect.")
    new_hash = await hash_password(body.new_password)
    keep = token_hash(_bearer(request) or "")
    async with write_lock:
        await db.execute("UPDATE users SET password_hash = ? WHERE id = ?", (new_hash, user["id"]))
        await db.execute(
            "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?", (user["id"], keep)
        )
        await db.commit()


@router.post("/invites", status_code=201)
async def create_invite(user: dict = Depends(current_user), db: aiosqlite.Connection = Depends(get_db)):
    """Single-use invite. The client turns the token into a link: <origin>/invite/<token>."""
    token = new_token()
    async with write_lock:
        await db.execute(
            "INSERT INTO invites (token_hash, created_by, expires_at) "
            "VALUES (?, ?, datetime('now', ?))",
            (token_hash(token), user["id"], f"+{INVITE_DAYS} days"),
        )
        await db.commit()
    return {"token": token, "expires_in_days": INVITE_DAYS}


async def _open_invite(db: aiosqlite.Connection, token: str):
    async with db.execute(
        """
        SELECT i.token_hash, u.username AS invited_by
        FROM invites i LEFT JOIN users u ON u.id = i.created_by
        WHERE i.token_hash = ? AND i.used_at IS NULL AND i.expires_at > datetime('now')
        """,
        (token_hash(token),),
    ) as cur:
        return await cur.fetchone()


@router.get("/invites/{token}")
async def preview_invite(token: str, db: aiosqlite.Connection = Depends(get_db)):
    invite = await _open_invite(db, token)
    if invite is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This invite link is invalid, used, or expired.")
    return {"invited_by": invite["invited_by"]}


@router.post("/invites/{token}/accept", response_model=SessionOut, status_code=201)
async def accept_invite(
    token: str, body: NewAccount, request: Request, db: aiosqlite.Connection = Depends(get_db)
):
    async with write_lock:
        # Re-check under the lock so two people can't both redeem one link.
        invite = await _open_invite(db, token)
        if invite is None:
            raise HTTPException(
                status.HTTP_404_NOT_FOUND, "This invite link is invalid, used, or expired."
            )
        try:
            user_id = await _create_user(db, body.username, body.password)
        except HTTPException:
            await db.rollback()
            raise
        await db.execute(
            "UPDATE invites SET used_at = datetime('now'), used_by = ? WHERE token_hash = ?",
            (user_id, invite["token_hash"]),
        )
        session = await _start_session(db, user_id, request)
        await db.commit()
    return SessionOut(token=session, user=User(id=user_id, username=body.username))


async def prune(db: aiosqlite.Connection) -> None:
    """Startup housekeeping: drop long-idle sessions and dead invites."""
    async with write_lock:
        await db.execute(
            "DELETE FROM sessions WHERE last_used_at < datetime('now', ?)",
            (f"-{SESSION_IDLE_DAYS} days",),
        )
        await db.execute(
            "DELETE FROM invites WHERE expires_at < datetime('now', '-30 days')"
        )
        await db.commit()
