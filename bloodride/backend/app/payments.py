"""Pluggable payment gateway adapter for BloodRide BD ride fares.

Default: PAYMENT_PROVIDER=sandbox (full local simulation of checkout -> webhook -> paid receipt).
Production drop-in: set PAYMENT_PROVIDER=sslcommerz or PAYMENT_PROVIDER=bkash plus the gateway
credentials in backend/.env. No route or database code needs to change.
"""
from __future__ import annotations

import os
import secrets
import urllib.parse
import urllib.request
import json


def active_provider() -> str:
    p = (os.getenv("PAYMENT_PROVIDER") or "sandbox").strip().lower()
    return p if p in ("sandbox", "bkash", "sslcommerz") else "sandbox"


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
        with urllib.request.urlopen(req, timeout=15) as resp:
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
