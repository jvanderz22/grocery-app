"""Password hashing and opaque tokens, stdlib only.

Passwords: scrypt with a per-password salt, stored as
"scrypt$<n>$<r>$<p>$<salt hex>$<hash hex>" so parameters can be raised later
without breaking existing hashes.

Session and invite tokens: 32 random bytes, handed to the client once. The
database stores only their SHA-256, so a leaked DB can't be replayed as logins.
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import secrets

_N, _R, _P = 2**14, 8, 1


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, dklen=32)


def hash_password_sync(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = _scrypt(password, salt, _N, _R, _P)
    return f"scrypt${_N}${_R}${_P}${salt.hex()}${digest.hex()}"


def verify_password_sync(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, digest = stored.split("$")
        if algo != "scrypt":
            return False
        got = _scrypt(password, bytes.fromhex(salt), int(n), int(r), int(p))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(got, bytes.fromhex(digest))


# scrypt takes ~50 ms on purpose; keep it off the event loop.
async def hash_password(password: str) -> str:
    return await asyncio.to_thread(hash_password_sync, password)


async def verify_password(password: str, stored: str) -> bool:
    return await asyncio.to_thread(verify_password_sync, password, stored)


# Verified against when the username doesn't exist, so a wrong username takes
# as long as a wrong password and response timing doesn't reveal which accounts exist.
DUMMY_HASH = hash_password_sync(secrets.token_hex(16))


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
