"""The road between two points, from a routing server, stored on the trip.

Called once when a rider accepts. If the routing server is unreachable the trip is still valid: the map
then draws nothing and the ETA falls back to the straight-line estimate, which is honest and already there.
"""
import ipaddress
import json
import logging
import math
import urllib.request
from urllib.parse import urlparse

from .config import OSRM_URL

log = logging.getLogger("bloodride.route")
OSRM = OSRM_URL


def haversine_metres(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (
        math.sin((p2 - p1) / 2) ** 2
        + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    )
    return 2.0 * r * math.asin(math.sqrt(min(1.0, a)))


_LOCAL_HOSTS = {"localhost", "osrm", "host.docker.internal", "127.0.0.1", "::1", "0.0.0.0"}


def osrm_hostname() -> str | None:
    """The routing server's host, parsed rather than substring-matched: a URL is not a needle."""
    try:
        return urlparse(OSRM_URL).hostname
    except ValueError:
        return None


def is_external_osrm() -> bool:
    """True when the routing server is not this machine or this compose network."""
    host = (osrm_hostname() or "").strip().strip("[]").lower()
    if not host:
        return False
    if host in _LOCAL_HOSTS:
        return False
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return True                       # a DNS name that is not in the local list
    return not (address.is_private or address.is_loopback)


def coarse_origin(lat: float, lng: float, decimals: int = 2) -> tuple[float, float]:
    """Snap a coordinate to a ~1.1 km grid cell (0.01 degrees) before it leaves the process.

    A 260 m offset toward the hospital is a reversible transformation: subtract it and the home is
    back. A grid cell is not: it says "somewhere in this square", which is all a routing estimate
    needs (AUDIT 10A P1-6). Two decimals is about 1.1 km north-south and 1.0 km east-west in Dhaka.
    """
    return round(float(lat), decimals), round(float(lng), decimals)


def privacy_origin(lat: float, lng: float) -> tuple[float, float]:
    """What may be sent to a third party. A local OSRM gets the exact point; anyone else gets a cell."""
    if is_external_osrm():
        return coarse_origin(lat, lng)
    return float(lat), float(lng)


def offset_donor_origin(
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
    min_offset_m: float = 260.0,
) -> tuple[float, float]:
    """The old 260 m offset toward the hospital. Kept because callers outside this module use it,
    but NOT used for third-party routing any more: it is reversible by subtraction, so it hid
    nothing (AUDIT 10A P1-6). Use privacy_origin() for anything that leaves the process."""
    dist_m = haversine_metres(from_lat, from_lng, to_lat, to_lng)
    if dist_m > min_offset_m:
        frac = min_offset_m / dist_m
        return (
            from_lat + (to_lat - from_lat) * frac,
            from_lng + (to_lng - from_lng) * frac,
        )
    # If donor is already within min_offset_m of hospital, shift along a fixed bearing away from home
    dlat = min_offset_m / 111_320.0
    return from_lat + dlat, from_lng


def road_route(from_lat: float, from_lng: float, to_lat: float, to_lng: float) -> tuple[dict | None, int | None]:
    """(GeoJSON LineString, minutes) or (None, None). Never raises."""
    url = OSRM_URL.format(from_lng, from_lat, to_lng, to_lat)
    try:
        with urllib.request.urlopen(url, timeout=4) as answer:
            body = json.load(answer)
        route = body["routes"][0]
        return route["geometry"], max(1, round(route["duration"] / 60))
    except Exception as exc:                     # noqa: BLE001 - a missing route is not a failed trip
        log.warning("no route from the routing server: %s", exc)
        return None, None
