"""Browser (VAPID) web push. The service worker subscribes, this router stores the subscription.

The PWA needs three things to subscribe:
  1. GET /api/push/vapid-public-key  the 65-byte uncompressed P-256 point a browser accepts
  2. POST /api/push/subscribe        the PushSubscription JSON (endpoint + p256dh + auth)
  3. DELIVERY through device_push_token platform='webpush' (app/push.py)

A subscription is per browser, not per account: signing out deactivates the row instead of deleting
it, and signing in again upserts the same endpoint.
"""
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from .. import db, notify, push
from ..auth import any_user

router = APIRouter(prefix="/api/push")


class WebPushSubscription(BaseModel):
    endpoint: str = Field(min_length=8, max_length=4096)
    keys: dict = Field(default_factory=dict)


def _keys(sub: WebPushSubscription) -> tuple[str, str]:
    p256dh = str(sub.keys.get("p256dh") or "").strip()
    auth = str(sub.keys.get("auth") or "").strip()
    if not p256dh or not auth:
        raise HTTPException(422, {"error": "missing_push_keys",
                                  "message": "The browser subscription needs p256dh and auth keys"})
    return p256dh, auth


@router.get("/vapid-public-key")
async def vapid_public_key():
    """What pushManager.subscribe needs. No session required: the key is public by design."""
    key = notify.vapid_public_key()
    return {"enabled": bool(key), "public_key": key, "provider": push.provider()}


@router.get("/public-key")
async def public_key_compat():
    """Kept for clients built before the endpoint was renamed."""
    return await vapid_public_key()


@router.post("/subscribe", status_code=201)
async def subscribe(sub: WebPushSubscription, user: dict = Depends(any_user)):
    """Store this browser's subscription. The endpoint is the unique token."""
    p256dh, auth = _keys(sub)
    row = await push.register_token(user["user_id"], sub.endpoint, "webpush", "donor", p256dh, auth)
    return {"subscribed": True, "platform": "webpush", "token_id": row["token_id"]}


@router.delete("/subscribe")
async def unsubscribe(endpoint: str | None = Query(default=None),
                      body: WebPushSubscription | None = None,
                      user: dict = Depends(any_user)):
    """Turn browser alerts off. The endpoint is accepted in the query string or the body."""
    value = (endpoint or (body.endpoint if body else "") or "").strip()
    if not value:
        raise HTTPException(422, {"error": "missing_endpoint", "message": "Say which browser to stop"})
    removed = await push.deactivate_token(user["user_id"], value)
    return {"deactivated": removed}


@router.get("/status")
async def status(user: dict = Depends(any_user)):
    """How many browsers this account currently has alerts switched on for."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT count(*)::int AS browsers FROM device_push_token
                WHERE user_id = %s AND platform = 'webpush' AND is_active""",
            (user["user_id"],))
        row = await cur.fetchone()
        cur = await conn.execute(
            """SELECT count(*)::int AS channels FROM notification_channel
                WHERE user_id = %s AND channel_type = 'web_push' AND is_active""",
            (user["user_id"],))
        legacy = await cur.fetchone()
    key = notify.vapid_public_key()
    return {"enabled": bool(key), "browsers": row["browsers"] + legacy["channels"],
            "provider": push.provider()}
