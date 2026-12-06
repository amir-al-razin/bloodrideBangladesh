-- The road the rider will actually take, stored when the trip is accepted, so the family sees a real
-- line and a real ETA instead of a straight line between two points.
--
-- Stored, not fetched live: a demo must not depend on a public routing server being awake, and the
-- answer for a fixed pair of points does not change.
ALTER TABLE trip ADD COLUMN IF NOT EXISTS route_geojson jsonb;   -- GeoJSON LineString, lng/lat order
ALTER TABLE trip ADD COLUMN IF NOT EXISTS route_minutes int;

INSERT INTO schema_version (version) VALUES ('0002_trip_route') ON CONFLICT DO NOTHING;
