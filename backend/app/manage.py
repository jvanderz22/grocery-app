"""Account recovery from a shell on the server (the app itself has no admin UI).

On Fly:
    fly ssh console -C "python -m app.manage users"
    fly ssh console -C "python -m app.manage invite"
    fly ssh console -C "python -m app.manage set-password <username>"   (prompts; use -t for a TTY)

Locally, run from backend/ (respects DATA_DIR / DB_PATH like the app).
"""
from __future__ import annotations

import argparse
import getpass
import sqlite3
import sys

from .config import DB_PATH
from .security import hash_password_sync, new_token, token_hash

INVITE_DAYS = 7


def _db() -> sqlite3.Connection:
    if not DB_PATH.exists():
        sys.exit(f"No database at {DB_PATH}. Start the app once first.")
    db = sqlite3.connect(DB_PATH)
    db.execute("PRAGMA foreign_keys=ON")
    return db


def cmd_users(_: argparse.Namespace) -> None:
    with _db() as db:
        rows = db.execute(
            "SELECT u.username, u.created_at, COUNT(s.token_hash) "
            "FROM users u LEFT JOIN sessions s ON s.user_id = u.id "
            "GROUP BY u.id ORDER BY u.id"
        ).fetchall()
    if not rows:
        print("No accounts yet. Open the app to run first-time setup.")
    for username, created, sessions in rows:
        print(f"{username:<24} created {created}  signed-in devices: {sessions}")


def cmd_invite(_: argparse.Namespace) -> None:
    token = new_token()
    with _db() as db:
        db.execute(
            "INSERT INTO invites (token_hash, created_by, expires_at) "
            "VALUES (?, NULL, datetime('now', ?))",
            (token_hash(token), f"+{INVITE_DAYS} days"),
        )
    print(f"Invite (single use, {INVITE_DAYS} days): <your app URL>/invite/{token}")


def cmd_set_password(args: argparse.Namespace) -> None:
    password = getpass.getpass(f"New password for {args.username}: ")
    if len(password) < 8:
        sys.exit("Password must be at least 8 characters.")
    if getpass.getpass("Again: ") != password:
        sys.exit("Passwords don't match.")
    with _db() as db:
        row = db.execute("SELECT id FROM users WHERE username = ?", (args.username,)).fetchone()
        if row is None:
            sys.exit(f"No account named {args.username!r}.")
        db.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (hash_password_sync(password), row[0]),
        )
        db.execute("DELETE FROM sessions WHERE user_id = ?", (row[0],))  # sign out everywhere
    print(f"Password updated; {args.username} is signed out on all devices.")


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.manage")
    sub = parser.add_subparsers(required=True)
    sub.add_parser("users", help="list accounts").set_defaults(fn=cmd_users)
    sub.add_parser("invite", help="print a new invite link").set_defaults(fn=cmd_invite)
    sp = sub.add_parser("set-password", help="reset someone's password")
    sp.add_argument("username")
    sp.set_defaults(fn=cmd_set_password)
    args = parser.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()
