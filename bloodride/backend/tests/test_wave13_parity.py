"""Wave 13 regression tests: authoritative BR error parity and push token ownership guard."""
from __future__ import annotations

import asyncio
from pathlib import Path
import re
import uuid

import httpx
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

import conftest
from app import ratelimit

ROOT = Path(__file__).resolve().parents[3]
DB_DIR = ROOT / "bloodride" / "db"
I18N_TSX = ROOT / "bloodride" / "frontend" / "lib" / "i18n.tsx"
LABELS_KT = ROOT / "bloodride" / "mobile" / "app" / "src" / "main" / "java" / "bd" / "bloodride" / "app" / "ui" / "Labels.kt"

PASSWORD = "pilot-test-password-1"


def _db_br_codes() -> set[str]:
    codes: set[str] = set()
    for path in DB_DIR.rglob("*.sql"):
        text = path.read_text(encoding="utf-8")
        codes.update(re.findall(r"ERRCODE\s*=\s*'(BR\d+)'", text))
    return codes


def test_every_db_br_code_exists_in_frontend_and_android():
    db_codes = _db_br_codes()
    assert db_codes, "expected BR codes in bloodride/db/"

    i18n_text = I18N_TSX.read_text(encoding="utf-8")
    bn_block_match = re.search(r"const BN_ERRORS:\s*Record<string,\s*string>\s*=\s*\{(.*?)\n\};", i18n_text, re.S)
    assert bn_block_match, "BN_ERRORS block not found in i18n.tsx"
    bn_codes = set(re.findall(r"^\s*(BR\d+)\s*:", bn_block_match.group(1), re.M))

    labels_text = LABELS_KT.read_text(encoding="utf-8")
    error_key_match = re.search(r"fun errorKey\(code: String\): K\? = when \(code\) \{(.*?)\n\}", labels_text, re.S)
    assert error_key_match, "errorKey() block not found in Labels.kt"
    kt_codes = set(re.findall(r'"(BR\d+)"', error_key_match.group(1)))

    missing_frontend = sorted(db_codes - bn_codes)
    missing_android = sorted(db_codes - kt_codes)
    assert not missing_frontend, f"Missing BR codes in frontend BN_ERRORS: {missing_frontend}"
    assert not missing_android, f"Missing BR codes in Android Labels.kt errorKey(): {missing_android}"


def _create_user(phone: str) -> int:
    with conftest.connect() as c:
        row = c.execute(
            "INSERT INTO app_user (full_name, phone, password_hash, account_type, phone_verified_at) "
            "VALUES ('Token Guard Test', %s, crypt(%s, gen_salt('bf')), 'member', now()) RETURNING user_id",
            (phone, PASSWORD),
        ).fetchone()
    return row["user_id"]


def _delete_user(phone: str) -> None:
    with conftest.connect() as c:
        c.execute("DELETE FROM app_user WHERE phone = %s", (phone,))


async def _with_app(fn):
    pool = AsyncConnectionPool(
        conftest.DB,
        min_size=1,
        max_size=4,
        open=False,
        kwargs={"row_factory": dict_row},
    )
    from app import main

    previous = main.db.pool
    main.db.pool = pool
    await pool.open()
    try:
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(
            transport=transport,
            base_url="https://testserver",
            timeout=60,
        ) as client:
            return await fn(client)
    finally:
        await pool.close()
        main.db.pool = previous


def test_push_token_ownership_guard_blocks_hijack_and_allows_after_deactivate():
    phone_a = "017" + str(uuid.uuid4().int)[-8:]
    phone_b = "018" + str(uuid.uuid4().int)[-8:]
    token = f"fcm-guard-test-{uuid.uuid4().hex}"
    _create_user(phone_a)
    _create_user(phone_b)

    async def scenario(client: httpx.AsyncClient):
        ratelimit.reset_rate_limits()
        r = await client.post("/api/auth/login", json={"phone": phone_a, "password": PASSWORD})
        assert r.status_code == 200, r.text
        r = await client.post(
            "/api/devices/push-token",
            json={"token": token, "platform": "android", "app_flavor": "donor"},
        )
        assert r.status_code == 201, r.text

        # User B tries to steal user A's active token -> 409 token_owned
        r = await client.post("/api/auth/login", json={"phone": phone_b, "password": PASSWORD})
        assert r.status_code == 200, r.text
        r = await client.post(
            "/api/devices/push-token",
            json={"token": token, "platform": "android", "app_flavor": "donor"},
        )
        assert r.status_code == 409, r.text
        body = r.json()
        detail = body.get("detail", body)
        assert detail.get("error") == "token_owned", body

        # User A signs out / deactivates token
        r = await client.post("/api/auth/login", json={"phone": phone_a, "password": PASSWORD})
        assert r.status_code == 200, r.text
        r = await client.delete("/api/devices/push-token", params={"token": token})
        assert r.status_code == 200, r.text
        assert r.json()["deactivated"] is True

        # Now user B can register the same device token cleanly
        r = await client.post("/api/auth/login", json={"phone": phone_b, "password": PASSWORD})
        assert r.status_code == 200, r.text
        r = await client.post(
            "/api/devices/push-token",
            json={"token": token, "platform": "android", "app_flavor": "donor"},
        )
        assert r.status_code == 201, r.text

    try:
        asyncio.run(_with_app(scenario))
    finally:
        _delete_user(phone_a)
        _delete_user(phone_b)
