"""Device push tokens: the Android apps and the browser register here, and deactivate on sign-out.

One endpoint, three verbs:
  POST   /api/devices/push-token   register or refresh (safe to call on every app start)
  GET    /api/devices/push-token   what this account currently has registered
  DELETE /api/devices/push-token   deactivate (sign-out), never delete the row: the history helps
"""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from .. import push
from ..auth import any_user

router = APIRouter(prefix="/api/devices")

Platform = Literal["android", "ios", "web", "webpush"]
AppFlavor = Literal["donor", "rider", "staff", "ops"]


class DeviceToken(BaseModel):
    token: str = Field(min_length=8, max_length=4096)
    platform: Platform = "android"
    app_flavor: AppFlavor = "donor"
    p256dh: str | None = Field(default=None, max_length=512)
    auth: str | None = Field(default=None, max_length=512)


@router.post("/push-token", status_code=201)
async def register(body: DeviceToken, user: dict = Depends(any_user)):
    """Register or refresh this device. Upsert on the token, so a reinstall is one row.
    A browser sends platform=webpush with the endpoint as the token and its two keys."""
    if body.platform == "webpush" and not (body.p256dh and body.auth):
        raise HTTPException(422, {"error": "missing_push_keys",
                                  "message": "A webpush token needs p256dh and auth keys"})
    row = await push.register_token(user["user_id"], body.token, body.platform, body.app_flavor,
                                    body.p256dh, body.auth)
    return {"registered": True, **row}


@router.get("/push-token")
async def list_registered(user: dict = Depends(any_user)):
    devices = await push.list_tokens(user["user_id"])
    return {"devices": devices, "count": len(devices)}


@router.delete("/push-token")
async def deactivate(token: str | None = Query(default=None), body: DeviceToken | None = None,
                     user: dict = Depends(any_user)):
    """Sign-out: stop sending to this device. The token is accepted in the query string or body."""
    value = (token or (body.token if body else "") or "").strip()
    if not value:
        raise HTTPException(422, {"error": "missing_token", "message": "Say which device token to remove"})
    removed = await push.deactivate_token(user["user_id"], value)
    return {"deactivated": removed}
