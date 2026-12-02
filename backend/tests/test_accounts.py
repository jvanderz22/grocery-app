from fastapi.testclient import TestClient

from app import accounts
from app.main import app
from conftest import bearer

PW = "correct horse"


def setup_first(c: TestClient, username="alice", password=PW, **extra) -> dict:
    return c.post("/api/auth/setup", json={"username": username, "password": password, **extra})


def login(c: TestClient, username="alice", password=PW):
    return c.post("/api/auth/login", json={"username": username, "password": password})


def invite(c: TestClient, token: str) -> str:
    res = c.post("/api/invites", headers=bearer(token))
    assert res.status_code == 201, res.text
    return res.json()["token"]


# --------------------------------------------------------------------- setup


def test_status_before_and_after_setup(anon):
    assert anon.get("/api/auth/status").json()["needs_setup"] is True
    assert setup_first(anon).status_code == 201
    assert anon.get("/api/auth/status").json()["needs_setup"] is False


def test_setup_only_once(anon):
    assert setup_first(anon).status_code == 201
    assert setup_first(anon, username="mallory").status_code == 409


def test_setup_code_required_when_configured(anon, monkeypatch):
    monkeypatch.setenv("APP_PASSWORD", "s3tup-code")
    status = anon.get("/api/auth/status").json()
    assert status["setup_code_required"] is True
    assert setup_first(anon).status_code == 403
    assert setup_first(anon, setup_code="wrong").status_code == 403
    assert setup_first(anon, setup_code="s3tup-code").status_code == 201


def test_setup_validates_input(anon):
    assert setup_first(anon, password="short").status_code == 422
    assert setup_first(anon, username="  ").status_code == 422
    assert setup_first(anon, username="<script>").status_code == 422


# ------------------------------------------------------------------- sign-in


def test_login_and_me(anon):
    setup_first(anon)
    res = login(anon)
    assert res.status_code == 200
    token = res.json()["token"]
    assert anon.get("/api/auth/me", headers=bearer(token)).json()["username"] == "alice"


def test_login_is_case_insensitive_on_username(anon):
    setup_first(anon, username="Alice")
    assert login(anon, username="alice").status_code == 200


def test_bad_credentials(anon):
    setup_first(anon)
    assert login(anon, password="nope nope").status_code == 401
    assert login(anon, username="bob").status_code == 401


def test_login_throttled_after_repeated_failures(anon):
    setup_first(anon)
    for _ in range(accounts._FAIL_LIMIT):
        assert login(anon, password="wrong pass").status_code == 401
    assert login(anon).status_code == 429  # even the right password, until the window passes


def test_api_requires_session(anon):
    assert anon.get("/api/auth/me").status_code == 401
    assert anon.post("/api/invites").status_code == 401
    assert anon.get("/api/auth/me", headers=bearer("made-up")).status_code == 401
    assert anon.get("/api/auth/me", headers={"Authorization": "Basic YWRtaW46eA=="}).status_code == 401


def test_no_www_authenticate_header(anon):
    # The SPA owns sign-in; this header would pop the browser's native dialog.
    assert "www-authenticate" not in anon.get("/api/auth/me").headers


def test_healthz_is_public(anon):
    assert anon.get("/healthz").status_code == 200  # Fly's health check can't sign in


def test_logout_revokes_only_that_session(anon):
    t1 = setup_first(anon).json()["token"]
    t2 = login(anon).json()["token"]
    assert anon.post("/api/auth/logout", headers=bearer(t1)).status_code == 204
    assert anon.get("/api/auth/me", headers=bearer(t1)).status_code == 401
    assert anon.get("/api/auth/me", headers=bearer(t2)).status_code == 200


def test_sessions_survive_restart(anon):
    token = setup_first(anon).json()["token"]
    with TestClient(app) as again:  # new lifespan = app restart / machine wake
        assert again.get("/api/auth/me", headers=bearer(token)).status_code == 200


def test_long_idle_session_expires(anon):
    token = setup_first(anon).json()["token"]
    db = anon.app.state.db
    anon.portal.call(db.execute, "UPDATE sessions SET last_used_at = datetime('now', '-400 days')")
    anon.portal.call(db.commit)
    assert anon.get("/api/auth/me", headers=bearer(token)).status_code == 401


def test_session_use_slides_last_used(anon):
    token = setup_first(anon).json()["token"]
    db = anon.app.state.db
    anon.portal.call(db.execute, "UPDATE sessions SET last_used_at = datetime('now', '-300 days')")
    anon.portal.call(db.commit)
    assert anon.get("/api/auth/me", headers=bearer(token)).status_code == 200

    async def idle_days():
        async with db.execute("SELECT julianday('now') - julianday(last_used_at) FROM sessions") as cur:
            return (await cur.fetchone())[0]

    assert anon.portal.call(idle_days) < 1  # touched, so the year starts over


# ------------------------------------------------------------------ password


def test_change_password_signs_out_other_devices(anon):
    phone = setup_first(anon).json()["token"]
    laptop = login(anon).json()["token"]
    res = anon.post(
        "/api/auth/password",
        json={"current_password": PW, "new_password": "battery staple"},
        headers=bearer(phone),
    )
    assert res.status_code == 204
    assert anon.get("/api/auth/me", headers=bearer(phone)).status_code == 200
    assert anon.get("/api/auth/me", headers=bearer(laptop)).status_code == 401
    assert login(anon).status_code == 401
    assert login(anon, password="battery staple").status_code == 200


def test_change_password_needs_current(anon):
    token = setup_first(anon).json()["token"]
    res = anon.post(
        "/api/auth/password",
        json={"current_password": "guess guess", "new_password": "battery staple"},
        headers=bearer(token),
    )
    assert res.status_code == 403


# ------------------------------------------------------------------- invites


def test_invite_flow(anon):
    alice = setup_first(anon).json()["token"]
    code = invite(anon, alice)

    assert anon.get(f"/api/invites/{code}").json() == {"invited_by": "alice"}
    res = anon.post(f"/api/invites/{code}/accept", json={"username": "bob", "password": PW})
    assert res.status_code == 201
    assert res.json()["user"]["username"] == "bob"
    bob = res.json()["token"]
    assert anon.get("/api/auth/me", headers=bearer(bob)).json()["username"] == "bob"
    assert login(anon, username="bob").status_code == 200


def test_invite_is_single_use(anon):
    alice = setup_first(anon).json()["token"]
    code = invite(anon, alice)
    anon.post(f"/api/invites/{code}/accept", json={"username": "bob", "password": PW})
    again = anon.post(f"/api/invites/{code}/accept", json={"username": "carol", "password": PW})
    assert again.status_code == 404
    assert anon.get(f"/api/invites/{code}").status_code == 404


def test_invite_not_burned_by_taken_username(anon):
    alice = setup_first(anon).json()["token"]
    code = invite(anon, alice)
    taken = anon.post(f"/api/invites/{code}/accept", json={"username": "ALICE", "password": PW})
    assert taken.status_code == 409
    ok = anon.post(f"/api/invites/{code}/accept", json={"username": "bob", "password": PW})
    assert ok.status_code == 201


def test_expired_invite(anon):
    alice = setup_first(anon).json()["token"]
    code = invite(anon, alice)
    db = anon.app.state.db
    anon.portal.call(db.execute, "UPDATE invites SET expires_at = datetime('now', '-1 minute')")
    anon.portal.call(db.commit)
    assert anon.get(f"/api/invites/{code}").status_code == 404


def test_bogus_invite(anon):
    assert anon.get("/api/invites/not-a-real-token").status_code == 404
    res = anon.post("/api/invites/not-a-real-token/accept", json={"username": "x", "password": PW})
    assert res.status_code == 404
