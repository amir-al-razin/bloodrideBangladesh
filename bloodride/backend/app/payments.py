"""Pluggable payment gateway adapter for BloodRide BD ride fares.

Default: PAYMENT_PROVIDER=sandbox (full local simulation of checkout -> webhook -> paid receipt).
Production drop-in: set PAYMENT_PROVIDER=sslcommerz or PAYMENT_PROVIDER=bkash plus the gateway
credentials in backend/.env. No route or database code needs to change.
"""
from __future__ import annotations

import json
import os
import secrets
import urllib.parse
import urllib.request

import httpx

from . import config


def active_provider() -> str:
    p = (os.getenv("PAYMENT_PROVIDER") or config.PAYMENT_PROVIDER or "sandbox").strip().lower()
    return p if p in ("sandbox", "bkash", "sslcommerz") else "invalid"


def make_gateway_ref(mission_id: int) -> str:
    return f"BR-{mission_id}-{secrets.token_hex(4).upper()}"


def make_sandbox_trx(method: str) -> str:
    prefix = {"bkash": "BKX", "nagad": "NGD", "card": "CRD"}.get(method, "SBX")
    return f"{prefix}{secrets.token_hex(4).upper()}"


def start_checkout(
    mission_id: int,
    amount_bdt: int,
    method: str,
    gateway_ref: str,
    callback_url: str,
    customer_name: str = "BloodRide Family",
    customer_phone: str = "01700000000",
) -> dict:
    """Create a checkout session with the configured payment provider.

    - sandbox: returns a simulated session ready for one-click confirm via /api/payments/webhook.
    - sslcommerz: calls SSLCommerz Session API using SSLCOMMERZ_STORE_ID / SSLCOMMERZ_STORE_PASSWD.
    - bkash: validates BKASH_APP_KEY / BKASH_APP_SECRET and returns tokenized checkout payload.
    """
    provider = active_provider()

    if provider == "sslcommerz":
        store_id = os.getenv("SSLCOMMERZ_STORE_ID", "").strip()
        store_pw = os.getenv("SSLCOMMERZ_STORE_PASSWD", "").strip()
        if not store_id or not store_pw:
            raise RuntimeError("SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWD must be set")
        live = os.getenv("SSLCOMMERZ_LIVE", "0") == "1"
        endpoint = (
            "https://securepay.sslcommerz.com/gwprocess/v4/api.php"
            if live else "https://sandbox.sslcommerz.com/gwprocess/v4/api.php"
        )
        form = urllib.parse.urlencode({
            "store_id": store_id,
            "store_passwd": store_pw,
            "total_amount": str(amount_bdt),
            "currency": "BDT",
            "tran_id": gateway_ref,
            "success_url": callback_url,
            "fail_url": callback_url,
            "cancel_url": callback_url,
            "ipn_url": callback_url,
            "product_name": f"BloodRide escort mission #{mission_id}",
            "product_category": "transport",
            "product_profile": "non-physical-goods",
            "cus_name": customer_name,
            "cus_email": "family@bloodridebd.com",
            "cus_add1": "Dhaka",
            "cus_city": "Dhaka",
            "cus_country": "Bangladesh",
            "cus_phone": customer_phone,
            "shipping_method": "NO",
        }).encode()
        req = urllib.request.Request(endpoint, data=form, method="POST")
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode())
        return {
            "provider": "sslcommerz",
            "gateway_ref": gateway_ref,
            "amount_bdt": amount_bdt,
            "method": method,
            "checkout_url": data.get("GatewayPageURL"),
            "sandbox": not live,
        }

    if provider == "bkash":
        if config.IS_PRODUCTION:
            raise RuntimeError(
                "bKash checkout is not implemented yet (no create/execute payment call); "
                "use sslcommerz or sandbox")
        app_key = os.getenv("BKASH_APP_KEY", "").strip()
        app_secret = os.getenv("BKASH_APP_SECRET", "").strip()
        if not app_key or not app_secret:
            raise RuntimeError("BKASH_APP_KEY and BKASH_APP_SECRET must be set")
        return {
            "provider": "bkash",
            "gateway_ref": gateway_ref,
            "amount_bdt": amount_bdt,
            "method": "bkash",
            "checkout_url": callback_url,
            "sandbox": os.getenv("BKASH_LIVE", "0") != "1",
        }

    if provider == "invalid":
        raise RuntimeError("PAYMENT_PROVIDER is not sandbox, sslcommerz or bkash")

    # Default: full local sandbox simulation using the exact same webhook path as production.
    return {
        "provider": "sandbox",
        "gateway_ref": gateway_ref,
        "amount_bdt": amount_bdt,
        "method": method,
        "sandbox": True,
        "suggested_trx_id": make_sandbox_trx(method),
        "webhook_url": "/api/payments/webhook",
    }


# ---------------------------------------------------------------- callback verification
# A webhook body is a claim, not a fact. In production the claim is only believed once the gateway
# itself answers. The sandbox provider is refused outright in production, so a deployment that has
# not configured a real gateway cannot be talked into marking rides paid (AUDIT 10A P1-1).
_SSLCOMMERZ_VALIDATOR = ("https://securepay.sslcommerz.com/validator/api/validationserverAPI.php",
                         "https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php")
_BKASH_DEFAULT_BASE = "https://tokenized.pay.bka.sh/v1.2.0-beta"
CALLBACK_TIMEOUT = 8.0


def _refused(reason: str) -> dict:
    return {"verified": False, "status": None, "reason": reason, "trx_id": None, "amount_bdt": None}


def _paid(trx_id: str | None, amount: int | None) -> dict:
    return {"verified": True, "status": "paid", "reason": "verified",
            "trx_id": trx_id, "amount_bdt": amount}


def _amount(value) -> int | None:
    try:
        return int(round(float(value)))
    except (TypeError, ValueError):
        return None


async def verify_callback(payload: dict, expected_ref: str,
                          expected_amount: int | None = None) -> dict:
    """Ask the gateway about this transaction. Never raises; a refusal is a dict with a reason."""
    provider = active_provider()
    if provider == "sandbox":
        if config.IS_PRODUCTION:
            return _refused("sandbox_provider_in_production")
        raw = str(payload.get("status") or "paid").strip().lower()
        status = "paid" if raw in ("paid", "valid", "validated", "success", "completed") else "failed"
        return {"verified": True, "status": status, "reason": "sandbox",
                "trx_id": str(payload.get("trx_id") or payload.get("val_id") or "").strip() or None,
                "amount_bdt": expected_amount}
    if provider == "sslcommerz":
        return await _verify_sslcommerz(payload, expected_ref, expected_amount)
    if provider == "bkash":
        if config.IS_PRODUCTION:
            return _refused("bkash_checkout_not_implemented")
        return await _verify_bkash(payload, expected_ref, expected_amount)
    return _refused("payment_provider_misconfigured")


async def _verify_sslcommerz(payload: dict, expected_ref: str,
                             expected_amount: int | None) -> dict:
    val_id = str(payload.get("val_id") or payload.get("trx_id") or "").strip()
    store_id = os.getenv("SSLCOMMERZ_STORE_ID", "").strip()
    store_pw = os.getenv("SSLCOMMERZ_STORE_PASSWD", "").strip()
    if not val_id:
        return _refused("missing_val_id")
    if not store_id or not store_pw:
        return _refused("sslcommerz_credentials_missing")
    live = os.getenv("SSLCOMMERZ_LIVE", "0") == "1"
    url = _SSLCOMMERZ_VALIDATOR[0] if live else _SSLCOMMERZ_VALIDATOR[1]
    try:
        async with httpx.AsyncClient(timeout=CALLBACK_TIMEOUT) as client:
            answer = await client.get(url, params={
                "val_id": val_id, "store_id": store_id, "store_passwd": store_pw,
                "format": "json",
            })
    except httpx.HTTPError as exc:
        return _refused(f"validator_unreachable:{type(exc).__name__}")
    if answer.status_code != 200:
        return _refused(f"validator_status:{answer.status_code}")
    try:
        data = answer.json()
    except ValueError:
        return _refused("validator_not_json")
    status = str(data.get("status") or "").upper()
    if status not in ("VALID", "VALIDATED"):
        return _refused(f"not_valid:{status or 'unknown'}")
    if str(data.get("tran_id") or "") != expected_ref:
        return _refused("reference_mismatch")
    if str(data.get("currency") or "").upper() != "BDT":
        return _refused("currency_mismatch")
    charged = _amount(data.get("amount"))
    if expected_amount is not None and charged != expected_amount:
        return _refused("amount_mismatch")
    return _paid(val_id, charged)


async def _verify_bkash(payload: dict, expected_ref: str, expected_amount: int | None) -> dict:
    payment_id = str(payload.get("paymentID") or payload.get("trx_id") or payload.get("trxID") or "").strip()
    app_key = os.getenv("BKASH_APP_KEY", "").strip()
    app_secret = os.getenv("BKASH_APP_SECRET", "").strip()
    username = os.getenv("BKASH_USERNAME", "").strip()
    password = os.getenv("BKASH_PASSWORD", "").strip()
    base = (os.getenv("BKASH_BASE_URL") or _BKASH_DEFAULT_BASE).rstrip("/")
    if not payment_id:
        return _refused("missing_payment_id")
    if not (app_key and app_secret):
        return _refused("bkash_credentials_missing")
    try:
        async with httpx.AsyncClient(timeout=CALLBACK_TIMEOUT) as client:
            grant = await client.post(
                f"{base}/tokenized/checkout/token/grant",
                json={"app_key": app_key, "app_secret": app_secret},
                headers={"username": username, "password": password,
                         "Content-Type": "application/json"},
            )
            if grant.status_code != 200:
                return _refused(f"token_status:{grant.status_code}")
            token = str(grant.json().get("idToken") or grant.json().get("id_token") or "")
            if not token:
                return _refused("no_id_token")
            query = await client.post(
                f"{base}/tokenized/checkout/payment/status",
                json={"paymentID": payment_id},
                headers={"Authorization": token, "X-APP-Key": app_key,
                         "Content-Type": "application/json"},
            )
    except httpx.HTTPError as exc:
        return _refused(f"gateway_unreachable:{type(exc).__name__}")
    if query.status_code != 200:
        return _refused(f"query_status:{query.status_code}")
    try:
        data = query.json()
    except ValueError:
        return _refused("query_not_json")
    state = str(data.get("transactionStatus") or "").strip().lower()
    if state != "completed":
        return _refused(f"not_completed:{state or 'unknown'}")
    invoice = str(data.get("merchantInvoiceNumber") or "").strip()
    if invoice != expected_ref:
        return _refused("reference_mismatch")
    charged = _amount(data.get("amount"))
    if expected_amount is not None and charged != expected_amount:
        return _refused("amount_mismatch")
    return _paid(str(data.get("trxID") or payment_id), charged)
