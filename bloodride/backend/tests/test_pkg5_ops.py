"""Package 5: ops desk on-call contact management."""
import asyncio
import sys
import uuid

import pytest
from fastapi import HTTPException
from fastapi.routing import APIRoute
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

import conftest
from app import db
from app.auth import admin_user
from app.routes import ops

_FAKE_ADMIN = {"user_id": 1, "account_type": "admin", "full_name": "Ops Test"}


def _run(coro):
    if sys.platform == "win32":
        return asyncio.run(coro, loop_factory=asyncio.SelectorEventLoop)
    return asyncio.run(coro)


async def _with_pool(coro_fn):
    pool = AsyncConnectionPool(
        conftest.DB, min_size=1, max_size=4, open=False, kwargs={"row_factory": dict_row}
    )
    prev = db.pool
    db.pool = pool
    await pool.open()
    try:
        return await coro_fn()
    finally:
        await pool.close()
        db.pool = prev


def test_add_list_and_remove_ops_contact():
    role = f"Test role {uuid.uuid4().hex[:6]}"
    created_id = None

    async def scenario():
        nonlocal created_id
        added = await ops.add_contact(
            ops.ContactBody(role=role, name="Ops Contact", phone="01711112222"), user=_FAKE_ADMIN
        )
        assert added["added"] is True
        created_id = added["contact_id"]

        listed = await ops.contacts(user=_FAKE_ADMIN)
        assert any(c["contact_id"] == created_id and c["role"] == role for c in listed)

        removed = await ops.remove_contact(created_id, user=_FAKE_ADMIN)
        assert removed == {"removed": True}
        created_id = None

        after = await ops.contacts(user=_FAKE_ADMIN)
        assert all(c["role"] != role for c in after)

        with pytest.raises(HTTPException) as exc:
            await ops.remove_contact(added["contact_id"], user=_FAKE_ADMIN)
        assert exc.value.status_code == 404

    try:
        _run(_with_pool(scenario))
    finally:
        if created_id is not None:
            with conftest.connect() as c:
                c.execute("DELETE FROM ops_contact WHERE contact_id = %s", (created_id,))


def test_add_ops_contact_rejects_incomplete_fields():
    async def scenario():
        with pytest.raises(HTTPException) as exc:
            await ops.add_contact(ops.ContactBody(role="   ", name="Ops", phone="017"), user=_FAKE_ADMIN)
        assert exc.value.status_code == 422

    _run(_with_pool(scenario))


def test_ops_contact_routes_require_admin():
    targets = {
        ("/api/ops/contacts", "POST"),
        ("/api/ops/contacts/{contact_id}", "DELETE"),
    }
    found = set()
    for route in ops.router.routes:
        if isinstance(route, APIRoute):
            for method in route.methods:
                if (route.path, method) in targets:
                    deps = [d.call for d in route.dependant.dependencies]
                    assert admin_user in deps, f"{method} {route.path} must depend on admin_user"
                    found.add((route.path, method))
    assert found == targets
