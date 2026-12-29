-- 0023: restore index use in the donor search.
--
-- donor_effective_location() chooses between home_location and a fresh current_location at query
-- time, so wrapping both columns in that expression stopped PostgreSQL using donor_home_gix or
-- donor_current_gix (about 540 ms full scan on 53k donors). Spell the same choice as two explicit
-- branches, each with its own indexed ST_DWithin: who matches is unchanged.
CREATE OR REPLACE FUNCTION donors_in_ring(p_request_id int, p_max_km numeric)
RETURNS TABLE(donor_id int, distance_km numeric)
LANGUAGE sql STABLE AS $$
    SELECT d.user_id,
           round((ST_Distance(
               CASE WHEN d.current_location IS NOT NULL
                     AND d.current_location_at > now() - interval '6 hours'
                    THEN d.current_location ELSE d.home_location END,
               h.location
           ) / 1000)::numeric, 2)
      FROM blood_request r
      JOIN hospital h ON h.hospital_id = r.hospital_id
      JOIN donor d ON d.blood_group = r.blood_group
      JOIN health_verdict hv ON hv.donor_id = d.user_id
     WHERE r.request_id = p_request_id
       -- Repeat the group as a scalar so the planner applies it before exact distance checks.
       AND d.blood_group = (SELECT blood_group FROM blood_request WHERE request_id = p_request_id)
       AND hv.verdict = 'can_donate'
       AND (hv.valid_until IS NULL OR hv.valid_until >= dhaka_today())
       AND d.is_available
       AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= dhaka_today())
       AND d.user_id <> r.requester_id
       AND NOT EXISTS (SELECT 1 FROM app_user u
                        WHERE u.user_id = d.user_id AND u.is_blocked)
       AND NOT EXISTS (SELECT 1 FROM mission am
                        WHERE am.donor_id = d.user_id
                          AND am.status NOT IN ('completed', 'cancelled', 'failed_screening'))
       -- Constant-radius branch lets PostGIS use donor_home_gix / donor_current_gix; the exact
       -- least(p_max_km, d.max_km) check below still decides who matches.
       AND (
           (d.current_location IS NOT NULL
            AND d.current_location_at > now() - interval '6 hours'
            AND ST_DWithin(d.current_location, h.location, p_max_km * 1000))
           OR
           ((d.current_location IS NULL
             OR d.current_location_at IS NULL
             OR d.current_location_at <= now() - interval '6 hours')
            AND ST_DWithin(d.home_location, h.location, p_max_km * 1000))
       )
       AND ST_DWithin(
           CASE WHEN d.current_location IS NOT NULL
                 AND d.current_location_at > now() - interval '6 hours'
                THEN d.current_location ELSE d.home_location END,
           h.location, least(p_max_km, d.max_km) * 1000)
       AND donor_will_take_alert(d.user_id, r.urgency)
       AND NOT EXISTS (SELECT 1 FROM donor_alert a
                        WHERE a.request_id = r.request_id AND a.donor_id = d.user_id)
     ORDER BY ST_Distance(
         CASE WHEN d.current_location IS NOT NULL
               AND d.current_location_at > now() - interval '6 hours'
              THEN d.current_location ELSE d.home_location END,
         h.location
     )
$$;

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
               round((ST_Distance(
                   CASE WHEN d.current_location IS NOT NULL
                         AND d.current_location_at > now() - interval '6 hours'
                        THEN d.current_location ELSE d.home_location END,
                   h.location
               ) / 1000)::numeric, 2) AS distance_km
          FROM blood_request r
          JOIN hospital h USING (hospital_id)
          JOIN donor d ON d.blood_group = r.blood_group
          JOIN community_member m ON m.user_id = d.user_id AND m.community_id = v_community
          JOIN health_verdict hv ON hv.donor_id = d.user_id
         WHERE r.request_id = p_request_id
           AND hv.verdict = 'can_donate'
           AND (hv.valid_until IS NULL OR hv.valid_until >= dhaka_today())
           AND d.is_available
           AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= dhaka_today())
           AND (
               (
                   d.current_location IS NOT NULL
                   AND d.current_location_at > now() - interval '6 hours'
                   AND ST_DWithin(d.current_location, h.location, d.max_km * 1000)
               )
               OR
               (
                   (d.current_location IS NULL
                    OR d.current_location_at IS NULL
                    OR d.current_location_at <= now() - interval '6 hours')
                   AND ST_DWithin(d.home_location, h.location, d.max_km * 1000)
               )
           )
           AND donor_will_take_alert(d.user_id, r.urgency)
           AND d.user_id <> r.requester_id
           AND NOT EXISTS (SELECT 1 FROM app_user u
                            WHERE u.user_id = d.user_id AND u.is_blocked)
           AND NOT EXISTS (SELECT 1 FROM mission am
                            WHERE am.donor_id = d.user_id
                              AND am.status NOT IN ('completed', 'cancelled', 'failed_screening'))
           AND NOT EXISTS (SELECT 1 FROM donor_alert a
                            WHERE a.request_id = r.request_id AND a.donor_id = d.user_id)
         ORDER BY ST_Distance(
             CASE WHEN d.current_location IS NOT NULL
                   AND d.current_location_at > now() - interval '6 hours'
                  THEN d.current_location ELSE d.home_location END,
             h.location
         )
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

INSERT INTO schema_version (version) VALUES ('0023_fix_donor_search_index') ON CONFLICT DO NOTHING;
