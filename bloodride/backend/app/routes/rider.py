"""The rider's side (phase 1, slice 4). Owner: package 3.

A rider is a vetted student on a motorbike. They see the area and the distance of a trip, never the
house and never the donor's number, until they accept. Verification codes (pickup, drop-off, arrival)
belong strictly to the donor and are never sent in any rider endpoint response.

Pages: GET /api/rider/trips (open trips near me + my active trip), POST /api/rider/trips/{id}/accept,
GET /api/rider/trips/{id}, POST /api/rider/trips/{id}/pickup, POST /api/rider/trips/{id}/checklist,
POST /api/rider/trips/{id}/drop-off, GET /api/rider/payouts.
"""
import asyncio
import json

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .. import db, events, push
from ..auth import any_user
from ..route import privacy_origin, road_route

router = APIRouter(prefix="/api/rider")


def _json(data):
    return json.loads(json.dumps(data, default=str))


async def rider_user(user: dict = Depends(any_user)) -> dict:
    """Signed in, and actually a rider. Checked in the database, not in the browser."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            "SELECT rider_type, plate_no, on_duty FROM rider WHERE user_id = %s", (user["user_id"],))
        row = await cur.fetchone()
    if not row:
        raise HTTPException(403, {"error": "not_rider", "message": "This is a rider page"})
    return {**user, "rider": row}


class Code(BaseModel):
    code: str


@router.get("/me")
async def me(user: dict = Depends(rider_user)):
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT coalesce(sum(pe.amount_bdt), 0)::int AS earned_bdt,
                      count(*) FILTER (WHERE pe.leg_no = 1 AND pe.kind = 'fare')::int AS leg1_count,
                      count(*) FILTER (WHERE pe.leg_no = 2 AND pe.kind = 'fare')::int AS leg2_count,
                      count(*)::int AS entries_count
                 FROM payout_entry pe
                 JOIN mission m ON m.mission_id = pe.mission_id
                WHERE m.rider_id = %s""",
            (user["user_id"],))
        payout_summary = await cur.fetchone()
    return _json({"full_name": user["full_name"], **user["rider"], "payout_summary": payout_summary})


@router.get("/payouts")
async def payouts(user: dict = Depends(rider_user)):
    """Split-leg immutable payout entries (Leg 1 at arrival, Leg 2 at drop-off) for this rider."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT pe.entry_id, pe.mission_id, pe.leg_no, pe.kind, pe.amount_bdt, pe.created_at,
                      m.status AS mission_status, r.blood_group, h.name AS hospital
                 FROM payout_entry pe
                 JOIN mission m ON m.mission_id = pe.mission_id
                 JOIN blood_request r ON r.request_id = m.request_id
                 JOIN hospital h ON h.hospital_id = r.hospital_id
                WHERE m.rider_id = %s
                ORDER BY pe.created_at DESC, pe.entry_id DESC""",
            (user["user_id"],))
        entries = await cur.fetchall()
    total = sum(e["amount_bdt"] for e in entries)
    return _json({"entries": entries, "total_bdt": total})


@router.post("/me/on-duty")
async def go_on_duty(body: dict, user: dict = Depends(rider_user)):
    on = bool(body.get("on_duty", True))
    async with db.tx() as conn:
        await conn.execute("UPDATE rider SET on_duty = %s WHERE user_id = %s", (on, user["user_id"]))
    return {"on_duty": on}


@router.get("/trips")
async def trips(lat: float | None = None, lng: float | None = None, user: dict = Depends(rider_user)):
    """My active trip, plus the missions waiting for a rider near me, sorted nearest donor first.
    Before accepting, a candidate row carries the area, pickup_distance_km (rider->donor), and
    distance_km (donor->hospital) only: no donor coordinates, no address, no donor name, no phone."""
    me_ = user["user_id"]
    rider_pt = (
        "ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography"
        if (lat is not None and lng is not None and 20.5 <= lat <= 26.7 and 88.0 <= lng <= 92.7)
        else "NULL::geography"
    )
    open_args = (lng, lat, lng, lat, me_) if rider_pt != "NULL::geography" else (me_,)
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT m.mission_id, m.status, r.blood_group, r.urgency, h.name AS hospital,
                      h.address AS hospital_address, a.distance_km AS donor_km,
                      round(t.quoted_fare_bdt) AS fare_bdt, t.est_km, t.est_min,
                      m.pickup_at, m.checklist_at, m.rest_minutes, m.donated_at,
                      m.code_attempts, m.code_locked_at,
                      CASE WHEN m.status = 'en_route' AND m.pickup_at IS NULL THEN u.phone END AS donor_phone,
                      greatest(0, ceil(extract(epoch FROM (coalesce(m.donated_at, now())
                        + make_interval(mins => m.rest_minutes) - now())) / 60)::int) AS rest_minutes_left
                 FROM mission m
                 JOIN app_user u ON u.user_id = m.donor_id
                 JOIN blood_request r USING (request_id)
                 JOIN hospital h USING (hospital_id)
                 JOIN donor_alert a USING (request_id, donor_id)
                 LEFT JOIN trip t ON t.mission_id = m.mission_id AND t.leg_no = 1
                WHERE m.rider_id = %s AND m.status NOT IN ('completed', 'cancelled', 'failed_screening')""",
            (me_,))
        mine = await cur.fetchall()
        for r in mine:
            if r.get("donor_phone") is None:
                r.pop("donor_phone", None)

        cur = await conn.execute(
            f"""SELECT m.mission_id, r.blood_group, r.urgency, h.name AS hospital,
                      (SELECT c.name FROM app_user u JOIN community c USING (community_id)
                        WHERE u.user_id = m.donor_id) AS area,
                      CASE WHEN {rider_pt} IS NOT NULL
                           THEN round((ST_Distance(
                                    {rider_pt},
                                    donor_effective_location(d.home_location, d.current_location, d.current_location_at)
                                ) / 1000)::numeric, 2)
                      END AS pickup_distance_km,
                      round((ST_Distance(
                                donor_effective_location(d.home_location, d.current_location, d.current_location_at),
                                h.location
                            ) / 1000)::numeric, 2) AS distance_km,
                      quote_fare(t.est_km, t.est_min) AS fare_bdt, t.est_km, t.est_min
                 FROM mission m
                 JOIN blood_request r USING (request_id)
                 JOIN hospital h USING (hospital_id)
                 JOIN donor d ON d.user_id = m.donor_id
                 CROSS JOIN LATERAL road_estimate(
                     ST_Distance(donor_effective_location(d.home_location, d.current_location, d.current_location_at),
                                 h.location)
                 ) t
                WHERE m.rider_id IS NULL
                  AND m.car_booked_at IS NULL
                  AND m.ride_requested = true
                  AND m.status IN ('reserved', 'en_route')
                  AND ST_DWithin(donor_effective_location(d.home_location, d.current_location, d.current_location_at),
                                 h.location, 8000)
                  AND NOT EXISTS (SELECT 1 FROM mission a WHERE a.rider_id = %s
                                   AND a.status NOT IN ('completed', 'cancelled', 'failed_screening'))
                ORDER BY pickup_distance_km ASC NULLS LAST, distance_km ASC""", open_args)
        open_ = await cur.fetchall()
    return _json({"active": mine, "open": open_})


@router.get("/trips/{mission_id}")
async def trip(mission_id: int, user: dict = Depends(rider_user)):
    """After accepting: the pickup area, the donor's first name only, the fare, and the donor's
    consented pickup pin ONLY while en_route and before pickup is confirmed. Never any code."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT m.mission_id, m.status, m.travel_mode,
                      m.pickup_at, m.checklist_at, m.rest_minutes, m.donated_at,
                      m.code_attempts, m.code_locked_at,
                      greatest(0, ceil(extract(epoch FROM (coalesce(m.donated_at, now())
                        + make_interval(mins => m.rest_minutes) - now())) / 60)::int) AS rest_minutes_left,
                      split_part(btrim(u.full_name), ' ', 1) AS donor_first_name,
                      d.pickup_landmark,
                      CASE WHEN m.status = 'en_route' AND m.pickup_at IS NULL THEN u.phone END AS donor_phone,
                      r.blood_group, r.urgency, h.name AS hospital, h.address AS hospital_address,
                      ST_Y(h.location::geometry) AS lat, ST_X(h.location::geometry) AS lng,
                      CASE WHEN rd.location_at > now() - interval '5 minutes'
                           THEN round(ST_Y(rd.last_location::geometry)::numeric, 5) END AS rider_lat,
                      CASE WHEN rd.location_at > now() - interval '5 minutes'
                           THEN round(ST_X(rd.last_location::geometry)::numeric, 5) END AS rider_lng,
                      CASE WHEN m.status = 'en_route' AND m.pickup_at IS NULL AND m.pickup_consent_at IS NOT NULL
                           THEN round(ST_Y(m.pickup_location::geometry)::numeric, 5) END AS donor_lat,
                      CASE WHEN m.status = 'en_route' AND m.pickup_at IS NULL AND m.pickup_consent_at IS NOT NULL
                           THEN round(ST_X(m.pickup_location::geometry)::numeric, 5) END AS donor_lng,
                      (m.pickup_consent_at IS NOT NULL) AS pickup_location_shared,
                      t.quoted_fare_bdt, t.est_km, t.est_min,
                      (SELECT max(changed_at) FROM mission_event e WHERE e.mission_id = m.mission_id) AS last_change
                 FROM mission m
                 JOIN donor_alert a USING (request_id, donor_id)
                 JOIN donor d ON d.user_id = m.donor_id
                 JOIN app_user u ON u.user_id = m.donor_id
                 JOIN blood_request r USING (request_id)
                 JOIN hospital h USING (hospital_id)
                 LEFT JOIN trip t ON t.mission_id = m.mission_id AND t.leg_no = 1
                 LEFT JOIN rider rd ON rd.user_id = m.rider_id
                WHERE m.mission_id = %s AND m.rider_id = %s""", (mission_id, user["user_id"]))
        row = await cur.fetchone()
    if not row:
        raise HTTPException(404, {"error": "not_found",
                                  "message": "That trip is not yours, or it is no longer active"})
    if row.get("donor_phone") is None:
        row.pop("donor_phone", None)
    return _json(row)


@router.post("/trips/{mission_id}/accept")
async def accept(mission_id: int, user: dict = Depends(rider_user)):
    async with db.tx() as conn:
        try:
            cur = await conn.execute(
                "CALL accept_mission(%s::int, %s::int, NULL, NULL, NULL, NULL, NULL)",
                (mission_id, user["user_id"]))
            row = await cur.fetchone()
        except psycopg.Error as exc:
            message = {
                "BR021": (404, "That trip is gone"),
                "BR022": (409, "Another rider took this trip first"),
                "BR024": (409, "Finish your current trip first"),
                "BR023": (403, "Go on duty before taking a trip"),
            }.get(exc.sqlstate, (409, "This trip cannot be taken"))
            raise HTTPException(message[0], {"error": exc.sqlstate, "message": message[1]}) from exc

    async with db.tx() as conn:
        cur = await conn.execute(
            """SELECT ST_Y(donor_effective_location(d.home_location, d.current_location,
                                                   d.current_location_at)::geometry) AS d_lat,
                      ST_X(donor_effective_location(d.home_location, d.current_location,
                                                   d.current_location_at)::geometry) AS d_lng,
                      ST_Y(h.location::geometry) AS h_lat, ST_X(h.location::geometry) AS h_lng
                 FROM mission m JOIN donor d ON d.user_id = m.donor_id
                 JOIN blood_request r USING (request_id) JOIN hospital h USING (hospital_id)
                WHERE m.mission_id = %s""", (mission_id,))
        ends = await cur.fetchone()
    route, minutes = (None, None)
    if ends:
        # The donor's consented pickup pin is never sent to a routing server, and a third-party
        # server gets a ~1 km cell instead of the home (AUDIT 10A P1-6).
        from_lat, from_lng = privacy_origin(ends["d_lat"], ends["d_lng"])
        route, minutes = await asyncio.to_thread(road_route, from_lat, from_lng, ends["h_lat"], ends["h_lng"])
        if route:
            async with db.tx() as conn:
                await conn.execute(
                    "UPDATE trip SET route_geojson = %s::jsonb, route_minutes = %s WHERE mission_id = %s AND leg_no = 1",
                    (json.dumps(route), minutes, mission_id))
    push.schedule(push.rider_dispatch(mission_id))     # the rider's phone, not the response path
    return {"accepted": True,
            "fare_bdt": row["p_fare_bdt"], "est_km": _json(row["p_est_km"]),
            "route": bool(route), "route_minutes": minutes}


class Checklist(BaseModel):
    helmet: bool
    phone_charged: bool


@router.post("/trips/{mission_id}/checklist")
async def checklist(mission_id: int, body: Checklist, user: dict = Depends(rider_user)):
    """Before anyone gets on the bike: spare helmet, charged phone. Ticked, logged, visible to ops."""
    async with db.tx() as conn:
        try:
            cur = await conn.execute("CALL rider_checklist(%s::int, %s::int, %s, %s, NULL)",
                                     (mission_id, user["user_id"], body.helmet, body.phone_charged))
            row = await cur.fetchone()
        except psycopg.Error as exc:
            raise HTTPException(404, {"error": "not_found", "message": "That trip is not yours"}) from exc
    return {"ready": row["p_ok"]}


async def _record_code_failure(mission_id: int) -> tuple[int, bool]:
    async with db.tx() as conn:
        cur = await conn.execute("CALL record_failed_code_attempt(%s::int, NULL, NULL)", (mission_id,))
        row = await cur.fetchone()
    return row["p_attempts"], bool(row["p_locked"])


@router.post("/trips/{mission_id}/pickup")
async def pickup(mission_id: int, body: Code, user: dict = Depends(rider_user)):
    """The donor reads four digits out loud. The trip stays en_route: getting on the bike is not arriving."""
    err_code = None
    try:
        async with db.tx() as conn:
            cur = await conn.execute("CALL confirm_pickup(%s::int, %s::int, %s, NULL)",
                                     (mission_id, user["user_id"], body.code.strip()))
            row = await cur.fetchone()
        return {"status": "picked_up", "pickup_at": _json(row["p_pickup_at"])}
    except HTTPException as exc:
        err = exc.__cause__
        err_code = getattr(err, "sqlstate", None)
        if err_code not in ("BR032", "BR033", "BR034", "BR039", "BR046", "BR031"):
            raise
    except psycopg.Error as exc:
        err_code = exc.sqlstate

    if err_code == "BR032":
        attempts, locked = await _record_code_failure(mission_id)
        if locked:
            raise HTTPException(423, {"error": "code_locked",
                                      "message": "Code entry locked after 5 failed attempts. Contact ops.",
                                      "attempts": attempts})
        raise HTTPException(409, {"error": "code_mismatch",
                                  "message": "That code does not match. Ask the donor to read it again",
                                  "attempts": attempts})
    if err_code == "BR039":
        raise HTTPException(423, {"error": "code_locked",
                                  "message": "Code entry locked after too many wrong attempts. Contact ops."})
    if err_code == "BR046":
        raise HTTPException(409, {"error": "rider_too_far",
                                  "message": "Move within 300 m of the pickup point before confirming pickup"})
    if err_code == "BR033":
        raise HTTPException(409, {"error": "checklist_missing",
                                  "message": "Tick the spare helmet and the phone first"})
    if err_code == "BR034":
        raise HTTPException(404, {"error": "not_found", "message": "That trip is not yours"})
    raise HTTPException(409, {"error": "wrong_stage", "message": "This trip is not ready for pickup"})


@router.post("/trips/{mission_id}/return")
async def unlock_return(mission_id: int, user: dict = Depends(rider_user)):
    """The way home, after the rest. The database counts the minutes and refuses early."""
    async with db.tx() as conn:
        cur = await conn.execute(
            "SELECT rider_id FROM mission WHERE mission_id = %s", (mission_id,))
        row = await cur.fetchone()
        if not row or row["rider_id"] != user["user_id"]:
            raise HTTPException(404, {"error": "not_found", "message": "That trip is not yours"})
        try:
            cur = await conn.execute("CALL unlock_return(%s::int, NULL, NULL, NULL)", (mission_id,))
            out = await cur.fetchone()
        except psycopg.Error as exc:
            if exc.sqlstate == "BR030":
                raise HTTPException(409, {"error": "rest_not_over",
                                          "message": "The donor is still resting"}) from exc
            raise
    return {"status": out["p_status"], "fare_bdt": out["p_fare_bdt"],
            "minutes_left": out["p_minutes_left"]}


@router.post("/trips/{mission_id}/drop-off")
async def drop_off(mission_id: int, body: Code, user: dict = Depends(rider_user)):
    """The last four digits, and the trip is closed for good (writes immutable Leg 2 payout)."""
    err_code = None
    try:
        async with db.tx() as conn:
            cur = await conn.execute("CALL confirm_dropoff(%s::int, %s::int, %s, NULL)",
                                     (mission_id, user["user_id"], body.code.strip()))
            row = await cur.fetchone()
        return {"status": row["p_status"]}
    except HTTPException as exc:
        err = exc.__cause__
        err_code = getattr(err, "sqlstate", None)
        if err_code not in ("BR030", "BR031", "BR032", "BR034", "BR039", "BR046"):
            raise
    except psycopg.Error as exc:
        err_code = exc.sqlstate

    if err_code == "BR032":
        attempts, locked = await _record_code_failure(mission_id)
        if locked:
            raise HTTPException(423, {"error": "code_locked",
                                      "message": "Code entry locked after 5 failed attempts. Contact ops.",
                                      "attempts": attempts})
        raise HTTPException(409, {"error": "code_mismatch",
                                  "message": "That code does not match. Ask the donor to read it again",
                                  "attempts": attempts})
    if err_code == "BR039":
        raise HTTPException(423, {"error": "code_locked",
                                  "message": "Code entry locked after too many wrong attempts. Contact ops."})
    if err_code == "BR046":
        raise HTTPException(409, {"error": "rider_too_far",
                                  "message": "Move within 350 m of the drop-off point before confirming drop-off"})
    if err_code == "BR030":
        raise HTTPException(409, {"error": "rest_not_over",
                                  "message": "The donor must finish resting before drop-off"})
    if err_code == "BR034":
        raise HTTPException(404, {"error": "not_found", "message": "That trip is not yours"})
    raise HTTPException(409, {"error": "wrong_stage",
                              "message": "The return leg is not unlocked yet"})


class Location(BaseModel):
    lat: float
    lng: float


@router.post("/me/location")
async def where_i_am(body: Location, user: dict = Depends(rider_user)):
    """The phone reports its position while a trip is open. Off a trip, the call is refused, so a
    rider is never tracked while they are simply going about their day."""
    if not (20.5 <= body.lat <= 26.7 and 88.0 <= body.lng <= 92.7):
        raise HTTPException(422, {"error": "bad_position", "message": "That position is outside Bangladesh"})
    async with db.tx() as conn:
        try:
            cur = await conn.execute("CALL set_rider_location(%s::int, %s, %s, NULL)",
                                     (user["user_id"], body.lat, body.lng))
            row = await cur.fetchone()
        except psycopg.Error as exc:
            if exc.sqlstate == "BR038":
                raise HTTPException(409, {"error": "not_on_a_trip",
                                          "message": "You are not on a trip, so nothing is tracked"}) from exc
            raise
    return {"at": _json(row["p_at"])}


@router.get("/ops-contact")
async def ops_contact(user: dict = Depends(rider_user)):
    """The number a rider is told to ring ("contact BloodRide ops") - until now no screen had one
    (AUDIT 10B P3-6). Only the on-call list, never a donor or a family number."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            "SELECT role, name, phone FROM ops_contact ORDER BY sort, role")
        contacts = await cur.fetchall()
    return _json({"contacts": contacts, "available": bool(contacts)})


@router.get("/trips/{mission_id}/events")
async def trip_events(mission_id: int, request: Request, user: dict = Depends(rider_user)):
    """Live status stream for an active trip using the shared LiveBoardBroadcaster."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            "SELECT request_id, status, rider_id, pickup_at FROM mission WHERE mission_id = %s AND rider_id = %s",
            (mission_id, user["user_id"]))
        row = await cur.fetchone()
    if not row:
        raise HTTPException(404, {"error": "not_found", "message": "That trip is not yours"})
    request_id = str(row["request_id"])

    def frame(mission: dict) -> str:
        return "data: " + json.dumps({
            "mission_id": mission_id,
            "status": mission["status"],
            "rider_id": mission["rider_id"],
            "pickup_at": _json(mission["pickup_at"]),
        }) + "\n\n"

    initial = {"status": row["status"], "rider_id": row["rider_id"], "pickup_at": row["pickup_at"]}
    last = (initial["status"], initial["rider_id"], initial["pickup_at"])
    q = events.broadcaster.subscribe(request_id)

    async def stream():
        try:
            yield frame(initial)
            while not await request.is_disconnected():
                try:
                    await asyncio.wait_for(q.get(), timeout=15.0)
                    while not q.empty():
                        q.get_nowait()
                    async with db.pool.connection() as conn2:
                        cur2 = await conn2.execute(
                            "SELECT status, rider_id, pickup_at FROM mission WHERE mission_id = %s",
                            (mission_id,))
                        r2 = await cur2.fetchone()
                    if not r2:
                        continue
                    # A released claim (rider_id back to NULL) or a confirmed pickup changes what
                    # the cockpit must show, even when the status string does not (AUDIT 10B P2-4).
                    now_key = (r2["status"], r2["rider_id"], r2["pickup_at"])
                    if now_key != last:
                        last = now_key
                        yield frame(r2)
                        if r2["status"] in ("completed", "cancelled", "failed_screening"):
                            break
                except asyncio.TimeoutError:
                    yield ": heartbeat\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            events.broadcaster.unsubscribe(request_id, q)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )
