"""The road between two points, from a routing server, stored on the trip.

Called once when a rider accepts. If the routing server is unreachable the trip is still valid: the map
then draws nothing and the ETA falls back to the straight-line estimate, which is honest and already there.
"""
import json
import logging
import math
import urllib.request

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


def is_external_osrm() -> bool:
    return "router.project-osrm.org" in OSRM_URL


def offset_donor_origin(
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
    min_offset_m: float = 260.0,
) -> tuple[float, float]:
    """Deterministically shift donor origin >= 250 m toward hospital so exact homes never leave backend."""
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
