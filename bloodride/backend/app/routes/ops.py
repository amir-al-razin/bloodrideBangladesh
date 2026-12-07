"""The ops desk (phase 1, slice 7). Owner: package 5.

One screen for everything that needs a human right now: approvals nobody decided, trips with no
rider, trips that stopped moving, donors who said they felt unwell, blocked numbers. Plus the five
reports the course asks for, each answering a question a doctor or an operator would actually ask.
"""
import json

import psycopg
from fastapi import APIRouter, Depends, HTTPException

from .. import db
from ..auth import admin_user

router = APIRouter(prefix="/api/ops")


def _json(data):
    return json.loads(json.dumps(data, default=str))


@router.get("/attention")
async def attention(user: dict = Depends(admin_user)):
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT kind, id, what, since, hospital_id FROM v_ops_attention
                ORDER BY since""")
        rows = await cur.fetchall()
    return _json({"count": len(rows), "items": rows})


@router.get("/live")
async def live(user: dict = Depends(admin_user)):
    """Every mission in flight, across all hospitals, with hospital and live rider coordinates."""
    cols = ", ".join(f"v.{c}" for c in _LIVE_COLUMNS)
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            f"""SELECT {cols},
                       round(ST_Y(h.location::geometry)::numeric, 5) AS hospital_lat,
                       round(ST_X(h.location::geometry)::numeric, 5) AS hospital_lng,
                       CASE WHEN rd.location_at > now() - interval '5 minutes'
                            THEN round(ST_Y(rd.last_location::geometry)::numeric, 5) END AS rider_lat,
                       CASE WHEN rd.location_at > now() - interval '5 minutes'
                            THEN round(ST_X(rd.last_location::geometry)::numeric, 5) END AS rider_lng
                  FROM v_live_missions v
                  JOIN hospital h ON h.hospital_id = v.hospital_id
                  LEFT JOIN rider rd ON rd.user_id = v.rider_id
                 WHERE v.status IN ('en_route', 'at_hospital', 'resting', 'returning')
                 ORDER BY v.last_move DESC""")
        return _json(await cur.fetchall())


_LIVE_COLUMNS = ("mission_id", "donor_name", "blood_group", "status", "rest_minutes_left",
                 "fare_leg1", "fare_leg2", "hospital", "hospital_id", "last_move")


@router.get("/calls")
async def calls(user: dict = Depends(admin_user)):
    """People who pressed 'call me'. This is the one place the two phone numbers sit together,
    because a human is about to dial one of them."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT rc.relay_id, rc.request_id, rc.note, rc.created_at,
                      r.blood_group, h.name AS hospital,
                      fromu.full_name AS asked_by_name, fromu.phone AS asked_by_phone,
                      other.full_name AS other_name, other.phone AS other_phone,
                      CASE WHEN rc.from_user_id = r.requester_id THEN 'family' ELSE 'donor' END AS asked_by
                 FROM relay_call rc
                 JOIN blood_request r USING (request_id)
                 JOIN hospital h USING (hospital_id)
                 JOIN app_user fromu ON fromu.user_id = rc.from_user_id
                 LEFT JOIN LATERAL (
                      SELECT u2.full_name, u2.phone
                        FROM donor_alert a JOIN app_user u2 ON u2.user_id = a.donor_id
                       WHERE a.request_id = rc.request_id AND a.donor_id <> rc.from_user_id
                         AND a.response IN ('accepted', 'backup')
                       LIMIT 1) other ON true
                WHERE rc.done_at IS NULL
                ORDER BY rc.created_at""")
        return _json(await cur.fetchall())


@router.post("/calls/{relay_id}/done")
async def call_done(relay_id: int, user: dict = Depends(admin_user)):
    async with db.tx() as conn:
        try:
            await conn.execute("CALL close_relay(%s::int, %s::int)", (relay_id, user["user_id"]))
        except psycopg.Error as exc:
            raise HTTPException(409, {"error": "relay_closed", "message": "That call was already closed"}) from exc
    return {"done": True}


@router.get("/contacts")
async def contacts(user: dict = Depends(admin_user)):
    """The numbers to ring when a blood bank is late or a rider is stuck."""
    async with db.pool.connection() as conn:
        cur = await conn.execute("SELECT contact_id, role, name, phone FROM ops_contact ORDER BY sort, role")
        return await cur.fetchall()


@router.post("/contacts")
async def add_contact(body: dict, user: dict = Depends(admin_user)):
    """Add an on-call phone number to the ops desk list."""
    role = (body.get("role") or "").strip()
    name = (body.get("name") or "").strip()
    phone = (body.get("phone") or "").strip()
    if not role or not name or not phone:
        raise HTTPException(422, {"error": "incomplete", "message": "Role, name and number are all needed"})
    async with db.tx() as conn:
        cur = await conn.execute(
            "INSERT INTO ops_contact (role, name, phone, sort) VALUES (%s, %s, %s, 99) RETURNING contact_id",
            (role, name, phone),
        )
        row = await cur.fetchone()
    return {"added": True, "contact_id": row["contact_id"]}


@router.delete("/contacts/{contact_id}")
async def remove_contact(contact_id: int, user: dict = Depends(admin_user)):
    """Remove an on-call phone number from the ops desk list."""
    async with db.tx() as conn:
        cur = await conn.execute("DELETE FROM ops_contact WHERE contact_id = %s", (contact_id,))
        if cur.rowcount == 0:
            raise HTTPException(404, {"error": "not_found", "message": "No such contact"})
    return {"removed": True}


@router.get("/reports")
async def reports(user: dict = Depends(admin_user)):
    """The five analytical queries. Each is a view, so the number can be read and argued with."""
    queries = {
        "approval_wait": "SELECT * FROM v_report_approval_wait ORDER BY median_minutes DESC",
        "unfilled": "SELECT * FROM v_report_unfilled",
        "circle_yield": "SELECT * FROM v_report_circle_yield LIMIT 12",
        "referrals": "SELECT * FROM v_report_referral_tree LIMIT 10",
        "rider_fares": "SELECT * FROM v_report_rider_fares",
    }
    out = {}
    async with db.pool.connection() as conn:
        for name, sql in queries.items():
            cur = await conn.execute(sql)
            out[name] = await cur.fetchall()
    return _json(out)


@router.post("/missions/{mission_id}/car")
async def book_car(mission_id: int, user: dict = Depends(admin_user)):
    """No rider took it in five minutes. The team books and pays for a car instead."""
    async with db.tx() as conn:
        try:
            cur = await conn.execute("CALL book_car(%s::int, %s::int, NULL)", (mission_id, user["user_id"]))
            row = await cur.fetchone()
        except psycopg.Error as exc:
            if exc.sqlstate == "BR031":
                raise HTTPException(409, {"error": "wrong_stage",
                                          "message": "That mission already has a rider, or is past this point"}) from exc
            raise HTTPException(400, {"error": exc.sqlstate, "message": str(exc)}) from exc
    return {"car_booked_at": _json(row["p_car_booked_at"])}


@router.post("/numbers/{user_id}/unblock")
async def unblock(user_id: int, user: dict = Depends(admin_user)):
    """A block from two reports can be wrong. The team can lift it, and the reports stay on record."""
    async with db.tx() as conn:
        cur = await conn.execute("UPDATE app_user SET is_blocked = false WHERE user_id = %s", (user_id,))
        if cur.rowcount == 0:
            raise HTTPException(404, {"error": "not_found", "message": "No such account"})
    return {"blocked": False}


@router.get("/funds")
async def charity_funds(user: dict = Depends(admin_user)):
    """Campus blood club charity funds and recent ledger entries."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT f.fund_id, f.name, f.balance_bdt, c.name AS community
                 FROM charity_fund f
                 LEFT JOIN community c USING (community_id)
                ORDER BY f.name""")
        funds = await cur.fetchall()
        cur = await conn.execute(
            """SELECT l.entry_id, f.name AS fund, l.entry_type, l.amount_bdt, l.mission_id, l.note, l.created_at
                 FROM charity_ledger l JOIN charity_fund f USING (fund_id)
                ORDER BY l.created_at DESC LIMIT 20""")
        ledger = await cur.fetchall()
    return _json({"funds": funds, "ledger": ledger})


@router.post("/funds/{fund_id}/contribute")
async def contribute_fund(fund_id: int, body: dict, user: dict = Depends(admin_user)):
    """Record a contribution into a campus blood club charity fund."""
    try:
        amount = int(body.get("amount_bdt", 0))
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, {"error": "bad_amount", "message": "Enter a whole Taka amount"}) from exc
    note = (body.get("note") or "").strip() or None
    async with db.tx() as conn:
        try:
            cur = await conn.execute(
                "CALL contribute_charity_fund(%s::int, %s::int, %s::int, %s, NULL)",
                (fund_id, amount, user["user_id"], note))
            row = await cur.fetchone()
        except psycopg.Error as exc:
            if exc.sqlstate == "BR043":
                raise HTTPException(422, {"error": "bad_amount", "message": "Amount must be positive"}) from exc
            if exc.sqlstate == "BR003":
                raise HTTPException(404, {"error": "not_found", "message": "No such fund"}) from exc
            raise
    return {"balance_bdt": row["p_new_balance"]}


@router.post("/missions/{mission_id}/sponsor")
async def sponsor_mission(mission_id: int, body: dict, user: dict = Depends(admin_user)):
    """Cover a mission's rider fare from a campus charity fund."""
    try:
        fund_id = int(body.get("fund_id", 0))
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, {"error": "bad_fund", "message": "Choose a charity fund"}) from exc
    async with db.tx() as conn:
        try:
            cur = await conn.execute(
                "CALL sponsor_mission_fare(%s::int, %s::int, %s::int, NULL, NULL)",
                (mission_id, fund_id, user["user_id"]))
            row = await cur.fetchone()
        except psycopg.Error as exc:
            if exc.sqlstate == "BR041":
                raise HTTPException(409, {"error": "insufficient_funds",
                                          "message": "That fund does not have enough balance"}) from exc
            if exc.sqlstate == "BR042":
                raise HTTPException(409, {"error": "already_sponsored",
                                          "message": "This mission fare is already covered"}) from exc
            if exc.sqlstate in ("BR021", "BR003"):
                raise HTTPException(404, {"error": "not_found", "message": "Mission or fund not found"}) from exc
            raise
    return {"sponsored": True, "amount_bdt": row["p_amount_bdt"], "balance_bdt": row["p_new_balance"]}


@router.post("/numbers/{user_id}/block")
async def block(user_id: int, user: dict = Depends(admin_user)):
    async with db.tx() as conn:
        cur = await conn.execute("UPDATE app_user SET is_blocked = true WHERE user_id = %s", (user_id,))
        if cur.rowcount == 0:
            raise HTTPException(404, {"error": "not_found", "message": "No such account"})
    return {"blocked": True}
