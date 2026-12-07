#!/usr/bin/env bash
# Expose the local BloodRide web app (and proxied /api) over free HTTPS using Cloudflare Tunnel.
# Gives real phones on mobile data instant HTTPS for browser GPS and Web Push at $0.
set -euo pipefail

PORT=${WEB_PORT:-3000}
if ! command -v cloudflared >/dev/null 2>&1; then
  echo "cloudflared is not installed. Install from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/" >&2
  exit 1
fi

echo "== Starting free HTTPS tunnel to http://127.0.0.1:${PORT} (Ctrl+C to stop)"
exec cloudflared tunnel --url "http://127.0.0.1:${PORT}"
