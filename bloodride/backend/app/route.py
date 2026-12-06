"""The road between two points, from a routing server, stored on the trip.

Called once when a rider accepts. If the routing server is unreachable the trip is still valid: the map
then draws nothing and the ETA falls back to the straight-line estimate, which is honest and already there.
"""
import json
import logging
import urllib.request

log = logging.getLogger("bloodride.route")

OSRM = "https://router.project-osrm.org/route/v1/driving/{},{};{},{}?overview=simplified&geometries=geojson"


def road_route(from_lat: float, from_lng: float, to_lat: float, to_lng: float) -> tuple[dict | None, int | None]:
    """(GeoJSON LineString, minutes) or (None, None). Never raises."""
    url = OSRM.format(from_lng, from_lat, to_lng, to_lat)
    try:
        with urllib.request.urlopen(url, timeout=4) as answer:
            body = json.load(answer)
        route = body["routes"][0]
        return route["geometry"], max(1, round(route["duration"] / 60))
    except Exception as exc:                     # noqa: BLE001 - a missing route is not a failed trip
        log.warning("no route from the routing server: %s", exc)
        return None, None
