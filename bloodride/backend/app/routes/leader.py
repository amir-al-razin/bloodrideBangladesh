"""The circle leader's console (phase 1, slice 1). Owner: package 5.

A leader vouches for the people in their circle and can remove one. They see who is available and
who is not. They never see a verdict, a wait date, or anything about anyone's health: the view they
read has no join to health_verdict at all, by construction.
"""
import json

import psycopg
from fastapi import APIRouter, Depends, HTTPException

from .. import db
from ..auth import any_user

router = APIRouter(prefix="/api/leader")


async def leader_user(user: dict = Depends(any_user)) -> dict:
    if user["account_type"] not in ("leader", "admin"):
        raise HTTPException(403, {"error": "not_leader",
                                  "message": "This page is for circle leaders"})
    return user


@router.get("/circles")
async def circles(user: dict = Depends(leader_user)):
    """The BloodRide team can look at any circle. A leader only ever sees their own."""
    async with db.pool.connection() as conn:
        if user["account_type"] == "admin":
            cur = await conn.execute(
                "SELECT community_id, name, kind FROM community ORDER BY kind, name")
        else:
            cur = await conn.execute(
                """SELECT community_id, name, kind FROM community
                    WHERE community_id = (SELECT community_id FROM app_user WHERE user_id = %s)""",
                (user["user_id"],))
        return json.loads(json.dumps(await cur.fetchall(), default=str))


@router.get("/circle")
async def circle(community_id: int | None = None, user: dict = Depends(leader_user)):
    async with db.pool.connection() as conn:
        # a leader reads their own circle; the team may name one, because they run the desks
        cur = await conn.execute(
            """SELECT c.community_id, c.name, c.kind, c.join_policy, c.email_domain
                 FROM community c
                WHERE c.community_id = coalesce(
                        CASE WHEN %s THEN %s::int END,
                        (SELECT community_id FROM app_user WHERE user_id = %s))""",
            (user["account_type"] == "admin", community_id, user["user_id"]))
        community = await cur.fetchone()
        if not community:
            raise HTTPException(404, {"error": "no_circle",
                                      "message": "This account has no circle. Sign in with a circle leader account."})

        cur = await conn.execute(
            """SELECT u.user_id, full_name AS name, is_available,
                      (SELECT count(*) FROM referral rf WHERE rf.inviter_id = u.user_id) AS invites_joined
                 FROM community_member m
                 JOIN app_user u ON u.user_id = m.user_id
                 LEFT JOIN donor d ON d.user_id = u.user_id
                WHERE m.community_id = %s AND u.account_type <> 'leader'
                ORDER BY u.full_name""", (community["community_id"],))
        members = await cur.fetchall()

        cur = await conn.execute(
            "SELECT code, kind, uses_left, expires_at FROM community_invite WHERE community_id = %s ORDER BY kind",
            (community["community_id"],))
        invites = await cur.fetchall()

        cur = await conn.execute(
            """SELECT members, available, not_donors FROM v_circle_health WHERE community_id = %s""",
            (community["community_id"],))
        counts = await cur.fetchone()
    return json.loads(json.dumps({"circle": community, "counts": counts,
                                  "members": members, "invites": invites}, default=str))


@router.delete("/members/{user_id}")
async def remove_member(user_id: int, user: dict = Depends(leader_user)):
    async with db.tx() as conn:
        cur = await conn.execute(
            """DELETE FROM community_member
                WHERE user_id = %s
                  AND community_id = (SELECT community_id FROM app_user WHERE user_id = %s)
               RETURNING community_id""",
            (user_id, user["user_id"]))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(404, {"error": "not_in_circle", "message": "That person is not in your circle"})
        await conn.execute(
            "UPDATE app_user SET community_id = NULL WHERE user_id = %s AND community_id = %s",
            (user_id, row["community_id"]),
        )
    return {"removed": True}


@router.post("/invites", status_code=201)
async def create_invite(body: dict, user: dict = Depends(leader_user)):
    """Create a cryptographic BR-XXXXXXXX invite code for the leader's circle."""
    kind = (body.get("kind") or "member").strip().lower()
    if kind not in ("member", "family"):
        raise HTTPException(422, {"error": "bad_kind", "message": "kind must be member or family"})
    try:
        uses = int(body.get("uses", 10))
        days = int(body.get("days", 30))
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, {"error": "bad_input", "message": "uses and days must be whole numbers"}) from exc
    if uses <= 0 or days <= 0:
        raise HTTPException(422, {"error": "bad_input", "message": "uses and days must be positive"})

    async with db.tx() as conn:
        cid = body.get("community_id") if user["account_type"] == "admin" else None
        if cid is None:
            cur = await conn.execute("SELECT community_id FROM app_user WHERE user_id = %s", (user["user_id"],))
            row = await cur.fetchone()
            cid = row["community_id"] if row else None
        if cid is None:
            raise HTTPException(404, {"error": "no_circle", "message": "No circle associated with this account"})
        try:
            cur = await conn.execute(
                "CALL create_community_invite(%s::int, %s::int, %s, %s::int, %s::int, NULL)",
                (user["user_id"], int(cid), kind, uses, days),
            )
            res = await cur.fetchone()
        except psycopg.Error as exc:
            if exc.sqlstate == "BR008":
                raise HTTPException(403, {"error": "not_allowed", "message": "You cannot create invites for this circle"}) from exc
            raise
    return {"code": res["p_code"], "community_id": int(cid), "kind": kind, "uses": uses, "days": days}


@router.delete("/invites/{code}")
async def revoke_invite(code: str, user: dict = Depends(leader_user)):
    """Revoke an invite code belonging to the leader's circle."""
    code_clean = code.strip().upper()
    async with db.tx() as conn:
        if user["account_type"] == "admin":
            cur = await conn.execute(
                "DELETE FROM community_invite WHERE code = %s RETURNING code",
                (code_clean,),
            )
        else:
            cur = await conn.execute(
                """DELETE FROM community_invite
                    WHERE code = %s
                      AND community_id = (SELECT community_id FROM app_user WHERE user_id = %s)
                   RETURNING code""",
                (code_clean, user["user_id"]),
            )
        if not await cur.fetchone():
            raise HTTPException(404, {"error": "invite_not_found", "message": "No such invite code for your circle"})
    return {"revoked": True, "code": code_clean}
