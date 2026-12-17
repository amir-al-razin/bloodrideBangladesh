"""The ops desk (phase 1, slice 7). Owner: package 5.

One screen for everything that needs a human right now: approvals nobody decided, trips with no
rider, trips that stopped moving, donors who said they felt unwell, blocked numbers. Plus the five
reports the course asks for, each answering a question a doctor or an operator would actually ask.
"""
import json
from datetime import date

import psycopg
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db, escalation
from ..auth import admin_user
from .auth import clean_phone
from .requests import COMPONENTS, GROUPS, start_alert_round, start_circle_round

router = APIRouter(prefix="/api/ops")

_ACK_KINDS = {
    "late_approval",
    "no_rider",
    "stalled_trip",
    "fare_help",
    "unwell_donor",
    "call_waiting",
    "blocked_number",
    "code_locked",
    "collusion_pair",
    "tele_recruit_needed",
}


class CohortBody(BaseModel):
    action: str | None = None
    cohort_id: int | None = None
    patient_name: str | None = None
    patient_phone: str | None = None
    patient_uhid: str | None = None
    hospital_id: int | None = None
    blood_group: str | None = None
    component: str = "rcc"
    interval_days: int = Field(default=21)
    next_due_date: date | None = None
    donor_ids: list[int] = Field(default_factory=list)


class AckBody(BaseModel):
    note: str | None = Field(default=None, max_length=500)


class UnlockCodeBody(BaseModel):
    note: str | None = Field(default=None, max_length=500)


class SponsorFareBody(BaseModel):
    fund_id: int | None = None
    mission_id: int | None = None


def _json(data):
    return json.loads(json.dumps(data, default=str))


@router.post("/escalation-tick")
async def escalation_tick(user: dict = Depends(admin_user)):
    """Run the escalation worker now. Same idempotent tick as the 60-second loop, for an operator
    who does not want to wait. Returns what it changed; a concurrent worker makes it a no-op."""
    res = await escalation.run_escalation_tick()
    return {"ran": True, **res}


@router.get("/attention")
async def attention(user: dict = Depends(admin_user)):
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT a.kind, a.id, a.what, a.since, a.hospital_id,
                      CASE
                          WHEN a.kind IN ('late_approval', 'tele_recruit_needed') THEN a.id::int
                          WHEN a.kind IN ('no_rider', 'stalled_trip', 'fare_help', 'code_locked', 'collusion_pair') THEN m.request_id
                          WHEN a.kind = 'unwell_donor' THEN dm.request_id
                          WHEN a.kind = 'call_waiting' THEN rc.request_id
                      END AS request_id,
                      CASE
                          WHEN a.kind IN ('no_rider', 'stalled_trip', 'fare_help', 'code_locked', 'collusion_pair') THEN m.mission_id
                          WHEN a.kind = 'unwell_donor' THEN dm.mission_id
                      END AS mission_id,
                      CASE
                          WHEN a.kind IN ('late_approval', 'tele_recruit_needed') THEN req_u.phone
                          WHEN a.kind IN ('no_rider', 'stalled_trip', 'fare_help', 'code_locked', 'collusion_pair') THEN m_donor_u.phone
                          WHEN a.kind = 'unwell_donor' THEN d_donor_u.phone
                          WHEN a.kind = 'call_waiting' THEN rc_u.phone
                          WHEN a.kind = 'blocked_number' THEN blk_u.phone
                      END AS phone,
                      CASE
                          WHEN a.kind IN ('no_rider', 'stalled_trip', 'fare_help', 'code_locked', 'collusion_pair')
                               THEN coalesce(m_rider_u.phone, m_req_u.phone)
                          WHEN a.kind = 'call_waiting' THEN rc_req_u.phone
                      END AS other_phone,
                      coalesce(r.blood_group, mr.blood_group, dmr.blood_group, rcr.blood_group) AS blood_group,
                      coalesce(r.component, mr.component, dmr.component, rcr.component) AS component,
                      coalesce(h.name, mh.name, dmh.name, rch.name) AS hospital_name
                 FROM v_ops_attention a
                 LEFT JOIN blood_request r
                        ON a.kind IN ('late_approval', 'tele_recruit_needed') AND r.request_id = a.id
                 LEFT JOIN app_user req_u ON req_u.user_id = r.requester_id
                 LEFT JOIN hospital h ON h.hospital_id = r.hospital_id
                 LEFT JOIN mission m
                        ON a.kind IN ('no_rider', 'stalled_trip', 'fare_help', 'code_locked', 'collusion_pair') AND m.mission_id = a.id
                 LEFT JOIN blood_request mr ON mr.request_id = m.request_id
                 LEFT JOIN hospital mh ON mh.hospital_id = mr.hospital_id
                 LEFT JOIN app_user m_donor_u ON m_donor_u.user_id = m.donor_id
                 LEFT JOIN app_user m_rider_u ON m_rider_u.user_id = m.rider_id
                 LEFT JOIN app_user m_req_u ON m_req_u.user_id = mr.requester_id
                 LEFT JOIN check_in ci ON a.kind = 'unwell_donor' AND ci.check_in_id = a.id
                 LEFT JOIN donation dn ON dn.donation_id = ci.donation_id
                 LEFT JOIN mission dm ON dm.mission_id = dn.mission_id
                 LEFT JOIN blood_request dmr ON dmr.request_id = dm.request_id
                 LEFT JOIN hospital dmh ON dmh.hospital_id = dmr.hospital_id
                 LEFT JOIN app_user d_donor_u ON d_donor_u.user_id = dn.donor_id
                 LEFT JOIN relay_call rc ON a.kind = 'call_waiting' AND rc.relay_id = a.id
                 LEFT JOIN app_user rc_u ON rc_u.user_id = rc.from_user_id
                 LEFT JOIN blood_request rcr ON rcr.request_id = rc.request_id
                 LEFT JOIN hospital rch ON rch.hospital_id = rcr.hospital_id
                 LEFT JOIN app_user rc_req_u ON rc_req_u.user_id = rcr.requester_id
                 LEFT JOIN app_user blk_u ON a.kind = 'blocked_number' AND blk_u.user_id = a.id
                ORDER BY a.since""")
        rows = await cur.fetchall()
    return _json({"count": len(rows), "items": rows})


@router.get("/live")
async def live(user: dict = Depends(admin_user)):
    """Every mission in flight, across all hospitals, with hospital and live rider coordinates."""
    cols = ", ".join(f"v.{c}" for c in _LIVE_COLUMNS)
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            f"""SELECT {cols},
                       ru.full_name AS rider_name,
                       ru.phone AS rider_phone,
                       round(ST_Y(h.location::geometry)::numeric, 5) AS hospital_lat,
                       round(ST_X(h.location::geometry)::numeric, 5) AS hospital_lng,
                       CASE WHEN rd.location_at > now() - interval '5 minutes'
                            THEN round(ST_Y(rd.last_location::geometry)::numeric, 5) END AS rider_lat,
                       CASE WHEN rd.location_at > now() - interval '5 minutes'
                            THEN round(ST_X(rd.last_location::geometry)::numeric, 5) END AS rider_lng
                  FROM v_live_missions v
                  JOIN hospital h ON h.hospital_id = v.hospital_id
                  LEFT JOIN rider rd ON rd.user_id = v.rider_id
                  LEFT JOIN app_user ru ON ru.user_id = v.rider_id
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
                      CASE WHEN rc.from_user_id = r.requester_id THEN donor_other.full_name ELSE requ.full_name END AS other_name,
                      CASE WHEN rc.from_user_id = r.requester_id THEN donor_other.phone ELSE requ.phone END AS other_phone,
                      CASE WHEN rc.from_user_id = r.requester_id THEN 'family' ELSE 'donor' END AS asked_by
                 FROM relay_call rc
                 JOIN blood_request r USING (request_id)
                 JOIN hospital h USING (hospital_id)
                 JOIN app_user fromu ON fromu.user_id = rc.from_user_id
                 JOIN app_user requ ON requ.user_id = r.requester_id
                 LEFT JOIN LATERAL (
                      SELECT u2.full_name, u2.phone
                        FROM donor_alert a JOIN app_user u2 ON u2.user_id = a.donor_id
                       WHERE a.request_id = rc.request_id AND a.donor_id <> rc.from_user_id
                         AND a.response IN ('accepted', 'backup')
                       ORDER BY (a.response = 'accepted') DESC, a.responded_at DESC NULLS LAST
                       LIMIT 1) donor_other ON rc.from_user_id = r.requester_id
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
            if exc.sqlstate == "BR021":
                raise HTTPException(404, {"error": "mission_not_found", "message": "Mission not found"}) from exc
            if exc.sqlstate == "BR034":
                raise HTTPException(403, {"error": "not_ops", "message": "Only ops can book a car"}) from exc
            raise HTTPException(400, {"error": "car_booking_failed", "message": "Could not book a car for this mission"}) from exc
    return {"car_booked_at": _json(row["p_car_booked_at"])}


@router.post("/missions/{mission_id}/unlock-code")
async def unlock_mission_code(
    mission_id: int,
    body: UnlockCodeBody | None = None,
    user: dict = Depends(admin_user),
):
    """Clear a 5-attempt PIN lockout after ops has spoken with the donor and rider."""
    note = (body.note or "").strip() if body else None
    async with db.tx() as conn:
        try:
            cur = await conn.execute(
                "SELECT * FROM unlock_mission_code(%s::int, %s::int, %s)",
                (mission_id, user["user_id"], note or None),
            )
            row = await cur.fetchone()
        except psycopg.Error as exc:
            if exc.sqlstate == "BR021":
                raise HTTPException(404, {"error": "mission_not_found", "message": "Mission not found"}) from exc
            if exc.sqlstate == "BR034":
                raise HTTPException(403, {"error": "not_ops", "message": "Only ops can unlock a mission code"}) from exc
            raise
    return {
        "unlocked": True,
        "mission_id": row["mission_id"],
        "request_id": row["request_id"],
        "code_attempts": row["code_attempts"],
        "unlocked_at": _json(row["unlocked_at"]),
    }


@router.post("/attention/{kind}/{target_id}/ack")
async def acknowledge_attention(
    kind: str,
    target_id: int,
    body: AckBody | None = None,
    user: dict = Depends(admin_user),
):
    """Acknowledge/close an ops attention item with an audit note."""
    kind_clean = (kind or "").strip()
    if kind_clean not in _ACK_KINDS:
        raise HTTPException(422, {"error": "bad_kind", "message": "Unknown attention item kind"})
    note = (body.note or "").strip() if body else None
    async with db.tx() as conn:
        await conn.execute(
            """INSERT INTO ops_ack (kind, target_id, acked_by, note)
               VALUES (%s, %s, %s, %s)
               ON CONFLICT (kind, target_id) DO UPDATE
                 SET acked_by = EXCLUDED.acked_by,
                     note = EXCLUDED.note,
                     acked_at = now()""",
            (kind_clean, target_id, user["user_id"], note or None),
        )
    return {"acked": True, "kind": kind_clean, "target_id": target_id}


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
            if exc.sqlstate == "BR053":
                raise HTTPException(409, {"error": "fare_help_not_requested",
                                          "message": "The family did not request fare help for this request"}) from exc
            if exc.sqlstate in ("BR021", "BR003"):
                raise HTTPException(404, {"error": "not_found", "message": "Mission or fund not found"}) from exc
            raise
    return {"sponsored": True, "amount_bdt": row["p_amount_bdt"], "balance_bdt": row["p_new_balance"]}


@router.post("/requests/{request_id}/sponsor-fare")
async def sponsor_request_fare(
    request_id: int,
    body: SponsorFareBody | None = None,
    user: dict = Depends(admin_user),
):
    """Sponsor a request's active mission fare from a charity fund when the family asked for fare help."""
    fund_id = body.fund_id if body else None
    mission_id = body.mission_id if body else None
    async with db.tx() as conn:
        mcur = await conn.execute(
            """SELECT m.mission_id
                 FROM mission m
                WHERE m.request_id = %s
                  AND m.status NOT IN ('cancelled', 'failed_screening')
                  AND (%s::int IS NULL OR m.mission_id = %s::int)
                ORDER BY (m.fare_payer IS NULL) DESC, m.created_at ASC
                LIMIT 1""",
            (request_id, mission_id, mission_id),
        )
        mrow = await mcur.fetchone()
        if not mrow:
            raise HTTPException(404, {"error": "mission_not_found", "message": "No active mission for this request"})
        if fund_id is None:
            fcur = await conn.execute(
                "SELECT fund_id FROM charity_fund WHERE balance_bdt >= 80 ORDER BY balance_bdt DESC LIMIT 1"
            )
            frow = await fcur.fetchone()
            if not frow:
                raise HTTPException(409, {"error": "insufficient_funds", "message": "No charity fund has enough balance"})
            fund_id = frow["fund_id"]
        try:
            cur = await conn.execute(
                "CALL sponsor_mission_fare(%s::int, %s::int, %s::int, NULL, NULL)",
                (mrow["mission_id"], fund_id, user["user_id"]),
            )
            row = await cur.fetchone()
        except psycopg.Error as exc:
            if exc.sqlstate == "BR041":
                raise HTTPException(409, {"error": "insufficient_funds",
                                          "message": "That fund does not have enough balance"}) from exc
            if exc.sqlstate == "BR042":
                raise HTTPException(409, {"error": "already_sponsored",
                                          "message": "This mission fare is already covered"}) from exc
            if exc.sqlstate == "BR053":
                raise HTTPException(409, {"error": "fare_help_not_requested",
                                          "message": "The family did not request fare help for this request"}) from exc
            if exc.sqlstate in ("BR021", "BR003"):
                raise HTTPException(404, {"error": "not_found", "message": "Mission or fund not found"}) from exc
            raise
    return {
        "sponsored": True,
        "request_id": request_id,
        "mission_id": mrow["mission_id"],
        "fund_id": fund_id,
        "amount_bdt": row["p_amount_bdt"],
        "balance_bdt": row["p_new_balance"],
    }


@router.post("/numbers/{user_id}/block")
async def block(user_id: int, user: dict = Depends(admin_user)):
    async with db.tx() as conn:
        cur = await conn.execute("UPDATE app_user SET is_blocked = true WHERE user_id = %s", (user_id,))
        if cur.rowcount == 0:
            raise HTTPException(404, {"error": "not_found", "message": "No such account"})
        await conn.execute("UPDATE donor SET is_available = false WHERE user_id = %s", (user_id,))
        await conn.execute("DELETE FROM user_session WHERE user_id = %s", (user_id,))
    return {"blocked": True}


@router.post("/requests/{request_id}/verify")
async def ops_verify_request(request_id: int, body: dict | None = None, user: dict = Depends(admin_user)):
    """Ops duty officer approves or rejects an overdue/escalated slip (records verifier_role = 'ops_duty')."""
    approve = bool((body or {}).get("approve", True))
    async with db.tx() as conn:
        cur = await conn.execute("SELECT slip_id FROM blood_request WHERE request_id = %s", (request_id,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(404, {"error": "not_found", "message": "Request not found"})
        await conn.execute("CALL review_slip(%s::int, %s::int, %s::boolean)",
                           (row["slip_id"], user["user_id"], approve))
    out = {"request_id": request_id, "approved": approve, "verifier_role": "ops_duty"}
    if approve:
        out["circle"] = await start_circle_round(request_id)
        out["search"] = await start_alert_round(request_id)
    return out


@router.post("/missions/{mission_id}/voucher")
async def approve_voucher(mission_id: int, body: dict | None = None, user: dict = Depends(admin_user)):
    """Approve a CNG/car self-reimbursement voucher capped at round-trip quote_fare."""
    raw_max = (body or {}).get("max_bdt")
    max_bdt = None
    if raw_max is not None:
        try:
            max_bdt = int(raw_max)
        except (TypeError, ValueError) as exc:
            raise HTTPException(422, {"error": "bad_amount", "message": "max_bdt must be a whole number"}) from exc
    async with db.tx() as conn:
        try:
            cur = await conn.execute(
                "CALL approve_ride_voucher(%s::int, %s::int, %s::int)",
                (mission_id, user["user_id"], max_bdt),
            )
            row = await cur.fetchone()
        except psycopg.Error as exc:
            if exc.sqlstate == "BR021":
                raise HTTPException(404, {"error": "not_found", "message": "Mission not found"}) from exc
            if exc.sqlstate in ("BR035", "BR008"):
                raise HTTPException(403, {"error": "not_ops", "message": "Only ops can approve vouchers"}) from exc
            if exc.sqlstate == "BR043":
                raise HTTPException(422, {"error": "bad_amount", "message": "Voucher cap must be positive"}) from exc
            raise
    return {"approved": True, "mission_id": mission_id, "voucher_max_bdt": row["p_max_bdt"]}


@router.get("/cohorts")
async def list_cohorts(user: dict = Depends(admin_user)):
    """Thalassemia recurring transfusion cohorts and their paired staggered donors."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT c.cohort_id, c.patient_name, c.patient_phone, c.patient_uhid,
                      c.hospital_id, h.name AS hospital, c.blood_group, c.component,
                      c.interval_days, c.last_transfusion, c.next_due_date, c.active,
                      coalesce(
                          json_agg(
                              json_build_object(
                                  'donor_id', cd.donor_id,
                                  'slot_order', cd.slot_order,
                                  'first_name', split_part(btrim(u.full_name), ' ', 1),
                                  'blood_group', d.blood_group,
                                  'next_eligible_date', d.next_eligible_date,
                                  'is_available', d.is_available
                              )
                              ORDER BY cd.slot_order
                          ) FILTER (WHERE cd.donor_id IS NOT NULL),
                          '[]'
                      ) AS donors
                 FROM thalassemia_cohort c
                 JOIN hospital h USING (hospital_id)
                 LEFT JOIN thalassemia_cohort_donor cd ON cd.cohort_id = c.cohort_id
                 LEFT JOIN donor d ON d.user_id = cd.donor_id
                 LEFT JOIN app_user u ON u.user_id = cd.donor_id
                GROUP BY c.cohort_id, h.name
                ORDER BY c.next_due_date ASC, c.cohort_id DESC"""
        )
        return _json(await cur.fetchall())


@router.post("/cohorts", status_code=201)
async def create_or_schedule_cohort(body: CohortBody, user: dict = Depends(admin_user)):
    """Create a thalassemia cohort (with up to 4 paired donors), or trigger scheduling for one."""
    if body.action == "schedule" and body.cohort_id:
        cohort_id = body.cohort_id
        async with db.tx() as conn:
            try:
                cur = await conn.execute(
                    "CALL schedule_cohort_transfusion(%s::int, %s::int, 'cohort.png', NULL, NULL, NULL)",
                    (cohort_id, user["user_id"]),
                )
                res = await cur.fetchone()
            except psycopg.Error as exc:
                if exc.sqlstate in ("BR003", "BR021"):
                    raise HTTPException(404, {"error": "not_found", "message": "Cohort not found"}) from exc
                if exc.sqlstate == "BR031":
                    raise HTTPException(409, {"error": "cannot_schedule", "message": "Cohort cannot be scheduled right now"}) from exc
                raise
        return {"scheduled": True, "cohort_id": cohort_id,
                "request_id": res["p_request_id"], "donor_id": res["p_donor_id"]}

    name = (body.patient_name or "").strip()
    if len(name) < 2:
        raise HTTPException(422, {"error": "bad_name", "message": "patient_name is required"})
    phone = clean_phone(body.patient_phone or "")
    bg = (body.blood_group or "").strip()
    if bg not in GROUPS:
        raise HTTPException(422, {"error": "bad_blood_group", "message": "Choose a valid blood group"})
    comp = (body.component or "rcc").strip().lower()
    if comp not in COMPONENTS:
        raise HTTPException(422, {"error": "bad_component", "message": "Choose a valid component"})
    if body.hospital_id is None:
        raise HTTPException(422, {"error": "bad_input", "message": "hospital_id and interval_days are required"})
    hospital_id = body.hospital_id
    interval_days = body.interval_days
    if not (21 <= interval_days <= 30):
        raise HTTPException(422, {"error": "bad_interval", "message": "interval_days must be between 21 and 30"})
    uhid = (body.patient_uhid or "").strip() or None
    donor_ids = body.donor_ids or []
    if len(donor_ids) > 4:
        raise HTTPException(422, {"error": "too_many_donors", "message": "A cohort pairs at most 4 donors"})

    async with db.tx() as conn:
        cur = await conn.execute(
            """INSERT INTO thalassemia_cohort (
                   patient_name, patient_phone, patient_uhid, hospital_id,
                   blood_group, component, interval_days, next_due_date, created_by
               )
               VALUES (%s, %s, %s, %s, %s, %s, %s, coalesce(%s::date, current_date), %s)
               RETURNING cohort_id, next_due_date""",
            (name, phone, uhid, hospital_id, bg, comp, interval_days, body.next_due_date, user["user_id"]),
        )
        created = await cur.fetchone()
        for idx, did in enumerate(donor_ids, start=1):
            await conn.execute(
                """INSERT INTO thalassemia_cohort_donor (cohort_id, donor_id, slot_order)
                   VALUES (%s, %s, %s) ON CONFLICT DO NOTHING""",
                (created["cohort_id"], did, idx),
            )
    return _json({"cohort_id": created["cohort_id"], "next_due_date": created["next_due_date"]})


@router.post("/cohorts/{cohort_id}/schedule")
async def schedule_cohort(cohort_id: int, user: dict = Depends(admin_user)):
    """Trigger the next scheduled transfusion request for a thalassemia cohort."""
    async with db.tx() as conn:
        try:
            cur = await conn.execute(
                "CALL schedule_cohort_transfusion(%s::int, %s::int, 'cohort.png', NULL, NULL, NULL)",
                (cohort_id, user["user_id"]),
            )
            res = await cur.fetchone()
        except psycopg.Error as exc:
            if exc.sqlstate in ("BR003", "BR021"):
                raise HTTPException(404, {"error": "not_found", "message": "Cohort not found"}) from exc
            if exc.sqlstate == "BR031":
                raise HTTPException(409, {"error": "cannot_schedule", "message": "Cohort cannot be scheduled right now"}) from exc
            raise
    return {"scheduled": True, "cohort_id": cohort_id,
            "request_id": res["p_request_id"], "donor_id": res["p_donor_id"]}


@router.get("/tele-recruit")
async def tele_recruit(user: dict = Depends(admin_user)):
    """Unfilled searching requests needing human tele-recruitment, with nearby eligible donor phone numbers."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT r.request_id, r.hospital_id, h.name AS hospital, r.blood_group, r.component,
                      r.bags_needed, r.urgency, r.needed_by, r.search_round, r.created_at,
                      coalesce(cand.candidates, '[]'::json) AS candidates
                 FROM blood_request r
                 JOIN hospital h USING (hospital_id)
                 JOIN requisition_slip s USING (slip_id)
                 LEFT JOIN LATERAL (
                     SELECT json_agg(row_to_json(c) ORDER BY c.distance_km ASC) AS candidates
                       FROM (
                           SELECT d.user_id AS donor_id, u.full_name, u.phone, d.blood_group,
                                  round((ST_Distance(
                                      donor_effective_location(d.home_location, d.current_location, d.current_location_at),
                                      h.location
                                  ) / 1000)::numeric, 2) AS distance_km,
                                  (SELECT max(dn.donated_on) FROM donation dn WHERE dn.donor_id = d.user_id) AS last_donated
                             FROM donor d
                             JOIN app_user u ON u.user_id = d.user_id
                             JOIN health_verdict hv ON hv.donor_id = d.user_id
                            WHERE d.blood_group = r.blood_group
                              AND d.is_available
                              AND NOT u.is_blocked
                              AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= current_date)
                              AND hv.verdict = 'can_donate'
                              AND (hv.valid_until IS NULL OR hv.valid_until >= current_date)
                              AND ST_DWithin(
                                      donor_effective_location(d.home_location, d.current_location, d.current_location_at),
                                      h.location, 15000
                                  )
                            ORDER BY distance_km ASC
                            LIMIT 10
                       ) c
                 ) cand ON true
                WHERE r.status = 'searching'
                  AND s.check_status = 'verified'
                  AND r.needed_by > now()
                  AND NOT EXISTS (
                      SELECT 1 FROM mission m
                       WHERE m.request_id = r.request_id
                         AND m.status NOT IN ('cancelled', 'failed_screening')
                  )
                  AND (r.search_round >= 2 OR r.created_at < now() - interval '15 minutes')
                ORDER BY (r.urgency = 'emergency') DESC, r.needed_by ASC"""
        )
        reqs = await cur.fetchall()
    return _json({"count": len(reqs), "requests": reqs})
