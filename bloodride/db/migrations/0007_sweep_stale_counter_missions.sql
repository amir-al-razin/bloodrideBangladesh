-- Bug 11: sweep stale missions left at the counter or in flight past a threshold
-- (default 6 hours since last status move) so abandoned demo/real missions do not
-- clutter the blood bank counter forever. Trigger 0004 clears arrival_code automatically.
CREATE OR REPLACE FUNCTION sweep_stale_missions(
    p_hospital_id int DEFAULT NULL,
    p_stale_hours int DEFAULT 6)
RETURNS TABLE(mission_id int, request_id int)
LANGUAGE plpgsql AS $$
BEGIN
    RETURN QUERY
    WITH stale AS (
        SELECT m.mission_id, m.request_id
          FROM mission m
          JOIN blood_request r USING (request_id)
         WHERE m.status IN ('reserved', 'en_route', 'at_hospital', 'resting', 'returning')
           AND (p_hospital_id IS NULL OR r.hospital_id = p_hospital_id)
           AND greatest(
                   m.created_at,
                   coalesce(m.pickup_at, m.created_at),
                   coalesce(m.donated_at, m.created_at),
                   coalesce((SELECT max(e.changed_at) FROM mission_event e WHERE e.mission_id = m.mission_id), m.created_at)
               ) < now() - make_interval(hours => p_stale_hours)
    ),
    closed AS (
        UPDATE mission m
           SET status = 'cancelled'
          FROM stale s
         WHERE m.mission_id = s.mission_id
        RETURNING m.mission_id, m.request_id
    )
    SELECT c.mission_id, c.request_id FROM closed c;
END $$;

INSERT INTO schema_version (version) VALUES ('0007_sweep_stale_counter_missions') ON CONFLICT DO NOTHING;
