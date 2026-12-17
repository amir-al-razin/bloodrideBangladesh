"""VAPID keypair loading and low-level Web Push transport (RFC 8291)."""
from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import threading

from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid
from pywebpush import WebPushException, webpush

from .config import VAPID_DIR, VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, VAPID_SUBJECT

log = logging.getLogger("bloodride.vapid")

# The keypair is loaded (or generated) on FIRST USE, never at import. Writing a file during a module
# import crashes every worker when the volume is root-owned, and two workers that each generate a
# key produce two different keypairs, so half the pushes fail (AUDIT 10A P0-1, P2-2). The creation
# below is atomic: os.O_CREAT|O_EXCL means exactly one process wins the race and the others read
# what it wrote. A failure is a warning, not a crash: push is a nudge, not the only channel.
_vapid_lock = threading.Lock()
_vapid_state: dict = {"vapid": None, "signing_key": None, "public": "", "fingerprint": "", "tried": False}


def _public_b64(vapid: Vapid) -> str:
    raw = vapid.public_key.public_bytes(serialization.Encoding.X962,
                                        serialization.PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _create_keypair_file(path) -> bool:
    """Create the PEM once, atomically. True when this process wrote it, False when it lost the
    race (the winner's file is readable) or the directory refuses writes."""
    try:
        VAPID_DIR.mkdir(parents=True, exist_ok=True)
        fd = os.open(str(path), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError:
        return False
    except OSError as exc:
        log.warning("web push is off: cannot create %s (%s)", path, exc)
        raise
    try:
        fresh = Vapid()
        fresh.generate_keys()
        with os.fdopen(fd, "wb") as handle:
            handle.write(fresh.private_pem())
        return True
    except Exception as exc:                       # noqa: BLE001 - one worker, one bad volume
        log.warning("web push is off: cannot generate a VAPID key in %s (%s)", path, exc)
        try:
            os.unlink(str(path))
        except OSError:
            pass
        return False


def _load_vapid() -> dict:
    """(vapid, signing key, base64url public key, fingerprint). Blocking, so guard with the lock."""
    if VAPID_PRIVATE_KEY:
        try:
            vapid = Vapid.from_pem(VAPID_PRIVATE_KEY.encode())
        except Exception as exc:                   # noqa: BLE001 - a bad secret must not stop boot
            log.warning("VAPID_PRIVATE_KEY is not a usable PEM (%s): web push is off", exc)
            return {"vapid": None, "signing_key": None, "public": "", "fingerprint": ""}
        derived = _public_b64(vapid)
        supplied = (VAPID_PUBLIC_KEY or "").strip()
        if supplied and supplied != derived:
            # Advertising a public key whose private half we do not hold makes every push fail.
            log.warning("VAPID_PUBLIC_KEY does not match VAPID_PRIVATE_KEY: advertising the derived key")
        return {"vapid": vapid, "signing_key": VAPID_PRIVATE_KEY, "public": derived,
                "fingerprint": hashlib.sha256(derived.encode()).hexdigest()[:16]}

    pem = VAPID_DIR / "private_key.pem"
    try:
        _create_keypair_file(pem)
        vapid = Vapid.from_file(str(pem))
    except Exception as exc:                       # noqa: BLE001 - read-only volume, bad PEM, ...
        log.warning("web push is off: cannot use %s (%s)", pem, exc)
        return {"vapid": None, "signing_key": None, "public": "", "fingerprint": ""}
    derived = _public_b64(vapid)
    return {"vapid": vapid, "signing_key": str(pem), "public": derived,
            "fingerprint": hashlib.sha256(derived.encode()).hexdigest()[:16]}


def _get_vapid() -> dict:
    """The keypair, loaded at most once per process. Tests may reset _vapid_state['tried']."""
    if _vapid_state["tried"]:
        return _vapid_state
    with _vapid_lock:
        if not _vapid_state["tried"]:
            _vapid_state.update(_load_vapid())
            _vapid_state["tried"] = True
            if _vapid_state["public"]:
                log.info("web push VAPID key ready (fingerprint %s)", _vapid_state["fingerprint"])
    return _vapid_state


def public_key() -> str:
    """The key the PWA subscribes with, read at call time so a test can replace it."""
    return _get_vapid()["public"]


def fingerprint() -> str:
    """A short, stable identifier for the public key. Two workers with the same fingerprint agree."""
    return _get_vapid()["fingerprint"]


def send_status(subscription: dict, payload: dict) -> tuple[bool, int | None]:
    """(sent, HTTP status of the push service). The status lets push.py prune dead endpoints."""
    state = _get_vapid()
    if not state["signing_key"]:
        return False, None
    try:
        webpush(subscription_info=subscription, data=json.dumps(payload),
                vapid_private_key=state["signing_key"], vapid_claims={"sub": VAPID_SUBJECT}, ttl=3600)
        return True, 200
    except WebPushException as exc:
        status = getattr(getattr(exc, "response", None), "status_code", None)
        log.warning("web push failed%s: %s", f" ({status})" if status else "", exc)
        return False, status
    except Exception as exc:                       # noqa: BLE001 - a malformed subscription
        log.warning("web push failed: %s: %s", type(exc).__name__, exc)
        return False, None
