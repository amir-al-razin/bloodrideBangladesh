-- Donor fresh location: asked when the site opens, rounded to ~200 m (0.002 deg),
-- and used for donor matching when under 6 hours old (falling back to home_location).
ALTER TABLE donor
  ADD COLUMN IF NOT EXISTS current_location    geography(Point, 4326),
  ADD COLUMN IF NOT EXISTS current_location_at timestamptz;

CREATE INDEX IF NOT EXISTS donor_current_gix ON donor USING GIST (current_location);

CREATE OR REPLACE FUNCTION donor_effective_location(
    p_home geography, p_current geography, p_current_at timestamptz)
RETURNS geography
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN p_current IS NOT NULL AND p_current_at > now() - interval '6 hours'
        THEN p_current
        ELSE p_home
    END
$$;

CREATE OR REPLACE PROCEDURE update_donor_current_location(
    p_donor_id int,
    p_lat double precision,
    p_lng double precision,
    INOUT p_rounded_lat double precision DEFAULT NULL,
    INOUT p_rounded_lng double precision DEFAULT NULL)
LANGUAGE plpgsql AS $$
BEGIN
    -- 0.002 degrees is ~220 m north-south and ~205 m east-west at Dhaka's latitude (~23.8 N).
    p_rounded_lat := round((p_lat / 0.002)::numeric)::double precision * 0.002;
    p_rounded_lng := round((p_lng / 0.002)::numeric)::double precision * 0.002;

    UPDATE donor
       SET current_location    = ST_SetSRID(ST_MakePoint(p_rounded_lng, p_rounded_lat), 4326)::geography,
           current_location_at = now()
     WHERE user_id = p_donor_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'donor_not_found: %', p_donor_id USING ERRCODE = 'BR004';
    END IF;
END $$;

-- Update donors_in_ring to match against fresh current_location (< 6 hours) when available.
CREATE OR REPLACE FUNCTION donors_in_ring(p_request_id int, p_max_km numeric)
RETURNS TABLE(donor_id int, distance_km numeric)
LANGUAGE sql STABLE AS $$
    SELECT d.user_id,
           round((ST_Distance(donor_effective_location(d.home_location, d.current_location, d.current_location_at),
                              h.location) / 1000)::numeric, 2)
      FROM blood_request r
      JOIN hospital h USING (hospital_id)
      JOIN donor d ON d.blood_group = r.blood_group
      JOIN health_verdict hv ON hv.donor_id = d.user_id
     WHERE r.request_id = p_request_id
       AND hv.verdict = 'can_donate'
       AND (hv.valid_until IS NULL OR hv.valid_until >= current_date)
       AND d.is_available
       AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= current_date)
       AND d.user_id <> r.requester_id
       AND NOT EXISTS (SELECT 1 FROM mission am
                        WHERE am.donor_id = d.user_id
                          AND am.status NOT IN ('completed', 'cancelled', 'failed_screening'))
       AND ST_DWithin(donor_effective_location(d.home_location, d.current_location, d.current_location_at),
                      h.location, least(p_max_km, d.max_km) * 1000)
       AND donor_will_take_alert(d.user_id, r.urgency)
       AND NOT EXISTS (SELECT 1 FROM donor_alert a
                        WHERE a.request_id = r.request_id AND a.donor_id = d.user_id)
     ORDER BY ST_Distance(donor_effective_location(d.home_location, d.current_location, d.current_location_at), h.location)
$$;

-- Update send_circle_wave to also use fresh current_location (< 6 hours) when available.
CREATE OR REPLACE FUNCTION send_circle_wave(p_request_id int, p_batch int DEFAULT 10)
RETURNS int
LANGUAGE plpgsql AS $$
DECLARE
    v_status    text;
    v_check     text;
    v_verified  boolean;
    v_community int;
    v_alerted   int;
BEGIN
    SELECT r.status, s.check_status, r.community_verified, r.community_id
      INTO v_status, v_check, v_verified, v_community
      FROM blood_request r JOIN requisition_slip s USING (slip_id)
     WHERE r.request_id = p_request_id
       FOR UPDATE OF r;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'request_not_found: %', p_request_id USING ERRCODE = 'BR003';
    END IF;
    IF v_status NOT IN ('open', 'searching') THEN
        RAISE EXCEPTION 'request_closed: request % is %', p_request_id, v_status USING ERRCODE = 'BR006';
    END IF;
    IF v_check <> 'verified' THEN
        RAISE EXCEPTION 'slip_not_approved: request % slip is %', p_request_id, v_check USING ERRCODE = 'BR002';
    END IF;
    IF NOT v_verified OR v_community IS NULL THEN
        RAISE EXCEPTION 'circle_unverified: request % has no proven community', p_request_id
              USING ERRCODE = 'BR017';
    END IF;

    WITH candidates AS (
        SELECT d.user_id,
               round((ST_Distance(donor_effective_location(d.home_location, d.current_location, d.current_location_at),
                                  h.location) / 1000)::numeric, 2) AS distance_km
          FROM blood_request r
          JOIN hospital h USING (hospital_id)
          JOIN donor d ON d.blood_group = r.blood_group
          JOIN community_member m ON m.user_id = d.user_id AND m.community_id = v_community
          JOIN health_verdict hv ON hv.donor_id = d.user_id
         WHERE r.request_id = p_request_id
           AND hv.verdict = 'can_donate'
           AND (hv.valid_until IS NULL OR hv.valid_until >= current_date)
           AND d.is_available
           AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= current_date)
           AND ST_DWithin(donor_effective_location(d.home_location, d.current_location, d.current_location_at),
                          h.location, d.max_km * 1000)
           AND donor_will_take_alert(d.user_id, r.urgency)
           AND d.user_id <> r.requester_id
           AND NOT EXISTS (SELECT 1 FROM mission am
                            WHERE am.donor_id = d.user_id
                              AND am.status NOT IN ('completed', 'cancelled', 'failed_screening'))
           AND NOT EXISTS (SELECT 1 FROM donor_alert a
                            WHERE a.request_id = r.request_id AND a.donor_id = d.user_id)
         ORDER BY ST_Distance(donor_effective_location(d.home_location, d.current_location, d.current_location_at), h.location)
         LIMIT p_batch
    )
    INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km)
    SELECT p_request_id, user_id, 0, distance_km FROM candidates;
    GET DIAGNOSTICS v_alerted = ROW_COUNT;

    UPDATE blood_request
       SET circle_wave_at = now(),
           status = CASE WHEN status = 'open' THEN 'searching' ELSE status END
     WHERE request_id = p_request_id;
    RETURN v_alerted;
END $$;

INSERT INTO schema_version (version) VALUES ('0008_donor_fresh_location') ON CONFLICT DO NOTHING;
