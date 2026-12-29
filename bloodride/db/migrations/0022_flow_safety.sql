-- 0022: flow, time and audit safety fixes found in the backend/database audit.
--
--  1. Quiet hours: reject impossible clock values such as 25:00-07:00 (they passed the old
--     CHECK and then made in_quiet_hours() raise inside the donor search), and make the DB
--     function treat malformed input as "no quiet hours" as its comment promised.
--  2. Backup promotion from donor_cancel_mission now stamps the arrival code, so a promoted
--     self-travel donor is not stuck at the counter with no code.
--  3. confirm_dropoff from resting (after the 20-minute timer) records the return leg through
--     the same trip/payout path instead of closing the mission without leg 2.
--  4. arrival_at_counter refuses an escorted mission before pickup is confirmed, so no leg-1
--     payout can be produced for a rider who never collected the donor.
--  5. accept_mission refuses a self-travel mission that did not request a ride.
--  6. A geofence check skipped because the rider never sent GPS is recorded on the mission and
--     shown to Ops (attention item + live mission fields) instead of leaving no trace.
--  7. Ops acknowledgement hides every attention kind, not just three of them.
--
-- Every statement is re-runnable; schema_version records the file at the end.

-- ---------------------------------------------------------------- 1. quiet hours
UPDATE donor
   SET quiet_hours = NULL
 WHERE quiet_hours IS NOT NULL
   AND quiet_hours !~ '^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$';

ALTER TABLE donor DROP CONSTRAINT IF EXISTS donor_quiet_hours_check;
ALTER TABLE donor ADD CONSTRAINT donor_quiet_hours_check
  CHECK (quiet_hours IS NULL OR quiet_hours ~ '^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$');

CREATE OR REPLACE FUNCTION in_quiet_hours(p_quiet text, p_at time DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN p_quiet IS NULL
          OR p_quiet !~ '^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$' THEN false
        ELSE (
            SELECT CASE WHEN x.qs <= x.qe THEN x.t >= x.qs AND x.t < x.qe
                        ELSE x.t >= x.qs OR x.t < x.qe END
              FROM (SELECT split_part(p_quiet, '-', 1)::time AS qs,
                           split_part(p_quiet, '-', 2)::time AS qe,
                           coalesce(p_at, (now() AT TIME ZONE 'Asia/Dhaka')::time) AS t) x
        )
    END
$$;

-- ---------------------------------------------------------------- 2. backup promotion arrival code
CREATE OR REPLACE PROCEDURE donor_cancel_mission(
    p_request_id int, p_donor_id int,
    INOUT p_promoted_donor_id int DEFAULT NULL, INOUT p_promoted_mission_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status     text;
    v_bags       int;
    v_mission_id int;
    v_pickup_at  timestamptz;
    v_backup_id  int;
    v_active     int;
BEGIN
    SELECT status, bags_needed INTO v_status, v_bags
      FROM blood_request
     WHERE request_id = p_request_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'request_not_found: %', p_request_id USING ERRCODE = 'BR003';
    END IF;

    SELECT mission_id, pickup_at INTO v_mission_id, v_pickup_at
      FROM mission
     WHERE request_id = p_request_id
       AND donor_id = p_donor_id
       AND status IN ('reserved', 'en_route')
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'cannot_cancel: donor % has no cancellable mission on request %',
              p_donor_id, p_request_id USING ERRCODE = 'BR031';
    END IF;
    IF v_pickup_at IS NOT NULL THEN
        RAISE EXCEPTION 'cannot_cancel: pickup already confirmed for mission %', v_mission_id
              USING ERRCODE = 'BR031';
    END IF;

    UPDATE mission SET status = 'cancelled', return_eligible = false
     WHERE mission_id = v_mission_id;

    UPDATE donor_alert
       SET response = 'declined', responded_at = now()
     WHERE request_id = p_request_id AND donor_id = p_donor_id;

    SELECT a.donor_id INTO v_backup_id
      FROM donor_alert a
      JOIN donor d ON d.user_id = a.donor_id
     WHERE a.request_id = p_request_id
       AND a.response = 'backup'
       AND d.is_available
       AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= dhaka_today())
       AND EXISTS (SELECT 1 FROM health_verdict hv
                    WHERE hv.donor_id = d.user_id
                      AND hv.verdict = 'can_donate'
                      AND (hv.valid_until IS NULL OR hv.valid_until >= dhaka_today()))
       AND NOT EXISTS (SELECT 1 FROM mission am
                        WHERE am.donor_id = d.user_id
                          AND am.status NOT IN ('completed', 'cancelled', 'failed_screening'))
     ORDER BY a.responded_at ASC NULLS LAST, a.donor_id ASC
     LIMIT 1;

    IF v_backup_id IS NOT NULL THEN
        INSERT INTO mission (request_id, donor_id, arrival_code)
        VALUES (p_request_id, v_backup_id, crypto_pin4())
        RETURNING mission_id INTO p_promoted_mission_id;

        UPDATE donor_alert
           SET response = 'accepted', responded_at = now(), seen_at = coalesce(seen_at, now())
         WHERE request_id = p_request_id AND donor_id = v_backup_id;

        p_promoted_donor_id := v_backup_id;
    END IF;

    SELECT count(*) INTO v_active
      FROM mission
     WHERE request_id = p_request_id
       AND status NOT IN ('cancelled', 'failed_screening');

    IF v_status IN ('filled', 'searching') THEN
        UPDATE blood_request
           SET status = CASE WHEN v_active >= v_bags THEN 'filled' ELSE 'searching' END
         WHERE request_id = p_request_id;
    END IF;

    PERFORM pg_notify('live_board', p_request_id::text);
END $$;

-- ---------------------------------------------------------------- 3/5. accept_mission (self-travel guard, 0020 base)
CREATE OR REPLACE PROCEDURE accept_mission(
    p_mission_id int, p_rider_id int,
    INOUT p_pickup_code char(4) DEFAULT NULL, INOUT p_dropoff_code char(4) DEFAULT NULL,
    INOUT p_arrival_code char(4) DEFAULT NULL,
    INOUT p_fare_bdt int DEFAULT NULL, INOUT p_est_km numeric DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status       text;
    v_rider        int;
    v_ride_wanted  boolean;
    v_pickup_loc   geography;
    v_metres       double precision;
    v_min          int;
    v_rate         int;
BEGIN
    SELECT status, rider_id, ride_requested INTO v_status, v_rider, v_ride_wanted
      FROM mission WHERE mission_id = p_mission_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF v_rider IS NOT NULL THEN
        RAISE EXCEPTION 'mission_taken: another rider already has mission %', p_mission_id USING ERRCODE = 'BR022';
    END IF;
    IF v_status NOT IN ('reserved', 'en_route') THEN
        RAISE EXCEPTION 'request_closed: mission % is %', p_mission_id, v_status USING ERRCODE = 'BR006';
    END IF;
    IF NOT coalesce(v_ride_wanted, true) THEN
        RAISE EXCEPTION 'wrong_stage: mission % is self-travel and did not ask for a rider', p_mission_id
              USING ERRCODE = 'BR031';
    END IF;
    IF EXISTS (SELECT 1 FROM mission m JOIN blood_request r USING (request_id)
                WHERE m.mission_id = p_mission_id AND r.status IN ('cancelled', 'closed', 'expired')) THEN
        RAISE EXCEPTION 'request_closed: the request behind mission % is closed', p_mission_id
              USING ERRCODE = 'BR006';
    END IF;
    IF EXISTS (SELECT 1 FROM app_user u WHERE u.user_id = p_rider_id AND u.is_blocked) THEN
        RAISE EXCEPTION 'phone_blocked: rider % is blocked', p_rider_id USING ERRCODE = 'BR015';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM rider WHERE user_id = p_rider_id AND on_duty) THEN
        RAISE EXCEPTION 'rider_not_available: % is not on duty', p_rider_id USING ERRCODE = 'BR023';
    END IF;
    IF EXISTS (SELECT 1 FROM mission a WHERE a.rider_id = p_rider_id
                AND a.status NOT IN ('completed', 'cancelled', 'failed_screening')) THEN
        RAISE EXCEPTION 'rider_busy: % already has an active trip', p_rider_id USING ERRCODE = 'BR024';
    END IF;

    SELECT coalesce(m.pickup_location,
                    donor_effective_location(d.home_location, d.current_location, d.current_location_at)),
           ST_Distance(
               coalesce(m.pickup_location,
                        donor_effective_location(d.home_location, d.current_location, d.current_location_at)),
               h.location
           ),
           fr.rate_id
      INTO v_pickup_loc, v_metres, v_rate
      FROM mission m
      JOIN donor d ON d.user_id = m.donor_id
      JOIN blood_request r ON r.request_id = m.request_id
      JOIN hospital h ON h.hospital_id = r.hospital_id
      CROSS JOIN LATERAL (SELECT rate_id FROM fare_rate ORDER BY effective_from DESC LIMIT 1) fr
     WHERE m.mission_id = p_mission_id;

    SELECT est_km, est_min INTO p_est_km, v_min FROM road_estimate(v_metres);
    p_fare_bdt     := quote_fare(p_est_km, v_min);
    p_pickup_code  := crypto_pin4();
    p_dropoff_code := crypto_pin4();
    p_arrival_code := crypto_pin4();

    INSERT INTO trip (mission_id, leg_no, rate_id, direction, est_km, est_min, quoted_fare_bdt)
    VALUES (p_mission_id, 1, v_rate, 'to_hospital', p_est_km, v_min, p_fare_bdt);

    UPDATE mission
       SET rider_id = p_rider_id, status = 'en_route', travel_mode = 'escorted',
           pickup_code = p_pickup_code, dropoff_code = p_dropoff_code,
           arrival_code = p_arrival_code,
           pickup_location = coalesce(pickup_location, v_pickup_loc),
           rider_claimed_at = now(), rider_released_at = NULL
     WHERE mission_id = p_mission_id;
END $$;

-- ---------------------------------------------------------------- 4. arrival_at_counter (requires pickup for escorted)
CREATE OR REPLACE PROCEDURE arrival_at_counter(
    p_mission_id int, p_staff_id int, p_code text,
    INOUT p_status text DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status       text;
    v_travel_mode  text;
    v_hospital     int;
    v_rider_id     int;
    v_pickup_at    timestamptz;
    v_attempts     int;
    v_locked_at    timestamptz;
    v_arrival_code char(4);
BEGIN
    SELECT m.status, m.travel_mode, r.hospital_id, m.rider_id, m.pickup_at,
           m.code_attempts, m.code_locked_at, m.arrival_code
      INTO v_status, v_travel_mode, v_hospital, v_rider_id, v_pickup_at,
           v_attempts, v_locked_at, v_arrival_code
      FROM mission m JOIN blood_request r USING (request_id)
     WHERE m.mission_id = p_mission_id
       FOR UPDATE OF m;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM app_user u LEFT JOIN hospital_staff hs ON hs.user_id = u.user_id
                    WHERE u.user_id = p_staff_id
                      AND (u.account_type = 'admin' OR hs.hospital_id = v_hospital)) THEN
        RAISE EXCEPTION 'not_your_hospital: staff % cannot confirm arrival at %', p_staff_id, v_hospital
              USING ERRCODE = 'BR035';
    END IF;
    IF v_locked_at IS NOT NULL OR v_attempts >= 5 THEN
        RAISE EXCEPTION 'code_locked: mission % is locked after % wrong attempts', p_mission_id, v_attempts
              USING ERRCODE = 'BR039';
    END IF;
    IF NOT (v_status = 'en_route' OR (v_status = 'reserved' AND v_travel_mode = 'self')) THEN
        RAISE EXCEPTION 'wrong_stage: mission % is %', p_mission_id, v_status USING ERRCODE = 'BR031';
    END IF;
    IF v_rider_id IS NOT NULL AND v_pickup_at IS NULL THEN
        RAISE EXCEPTION 'wrong_stage: pickup is not confirmed for mission %', p_mission_id
              USING ERRCODE = 'BR031';
    END IF;
    IF v_arrival_code IS DISTINCT FROM btrim(p_code) THEN
        RAISE EXCEPTION 'code_mismatch: that is not the arrival code on the donor''s phone'
              USING ERRCODE = 'BR032';
    END IF;

    UPDATE mission
       SET status = 'at_hospital', code_attempts = 0, code_locked_at = NULL
     WHERE mission_id = p_mission_id
    RETURNING status INTO p_status;

    IF v_rider_id IS NOT NULL THEN
        INSERT INTO payout_entry (mission_id, leg_no, kind, amount_bdt)
        SELECT t.mission_id, 1, 'fare', t.quoted_fare_bdt
          FROM trip t
         WHERE t.mission_id = p_mission_id AND t.leg_no = 1
        ON CONFLICT DO NOTHING;
    END IF;
END $$;

-- ---------------------------------------------------------------- 6. GPS bypass columns
ALTER TABLE mission
  ADD COLUMN IF NOT EXISTS pickup_gps_bypass_at  timestamptz,
  ADD COLUMN IF NOT EXISTS dropoff_gps_bypass_at timestamptz;

CREATE OR REPLACE PROCEDURE confirm_pickup(
    p_mission_id int, p_rider_id int, p_code text,
    INOUT p_pickup_at timestamptz DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status      text;
    v_attempts    int;
    v_locked_at   timestamptz;
    v_pickup_code char(4);
    v_checklist   timestamptz;
    v_target_loc  geography;
    v_rider_loc   geography;
    v_rider_at    timestamptz;
BEGIN
    SELECT m.status, m.code_attempts, m.code_locked_at, m.pickup_code, m.checklist_at,
           coalesce(m.pickup_location,
                    donor_effective_location(d.home_location, d.current_location, d.current_location_at)),
           rd.last_location, rd.location_at
      INTO v_status, v_attempts, v_locked_at, v_pickup_code, v_checklist,
           v_target_loc, v_rider_loc, v_rider_at
      FROM mission m
      JOIN donor d ON d.user_id = m.donor_id
      JOIN rider rd ON rd.user_id = m.rider_id
     WHERE m.mission_id = p_mission_id AND m.rider_id = p_rider_id
       FOR UPDATE OF m;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'not_your_mission: % is not rider %''s', p_mission_id, p_rider_id USING ERRCODE = 'BR034';
    END IF;
    IF v_locked_at IS NOT NULL OR v_attempts >= 5 THEN
        RAISE EXCEPTION 'code_locked: mission % is locked after % wrong attempts', p_mission_id, v_attempts
              USING ERRCODE = 'BR039';
    END IF;
    IF v_status <> 'en_route' THEN
        RAISE EXCEPTION 'wrong_stage: mission % is %', p_mission_id, v_status USING ERRCODE = 'BR031';
    END IF;
    IF v_pickup_code IS DISTINCT FROM btrim(p_code) THEN
        RAISE EXCEPTION 'code_mismatch: that is not the pickup code' USING ERRCODE = 'BR032';
    END IF;
    IF v_checklist IS NULL THEN
        RAISE EXCEPTION 'checklist_missing: tick the spare helmet and the charged phone first'
              USING ERRCODE = 'BR033';
    END IF;
    IF v_rider_loc IS NOT NULL THEN
        IF v_rider_at IS NULL OR v_rider_at <= now() - interval '5 minutes' THEN
            RAISE EXCEPTION 'rider_gps_stale: refresh GPS before confirming pickup'
                  USING ERRCODE = 'BR046';
        END IF;
        IF NOT ST_DWithin(v_rider_loc, v_target_loc, 300) THEN
            RAISE EXCEPTION 'rider_too_far: move within 300 m of pickup point to confirm pickup'
                  USING ERRCODE = 'BR046';
        END IF;
    END IF;

    UPDATE mission
       SET pickup_at = now(),
           pickup_location = coalesce(pickup_location, v_target_loc),
           pickup_gps_bypass_at = CASE WHEN v_rider_loc IS NULL THEN now() ELSE pickup_gps_bypass_at END,
           code_attempts = 0, code_locked_at = NULL
     WHERE mission_id = p_mission_id
    RETURNING pickup_at INTO p_pickup_at;
END $$;

CREATE OR REPLACE PROCEDURE confirm_dropoff(
    p_mission_id int, p_rider_id int, p_code text,
    INOUT p_status text DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status       text;
    v_attempts     int;
    v_locked_at    timestamptz;
    v_dropoff_code char(4);
    v_donated_at   timestamptz;
    v_rest_minutes int;
    v_target_loc   geography;
    v_rider_loc    geography;
    v_rider_at     timestamptz;
    v_metres       double precision;
    v_km           numeric;
    v_min          int;
    v_rate         int;
    v_fare         int;
BEGIN
    SELECT m.status, m.code_attempts, m.code_locked_at, m.dropoff_code,
           m.donated_at, m.rest_minutes,
           coalesce(m.pickup_location,
                    donor_effective_location(d.home_location, d.current_location, d.current_location_at)),
           rd.last_location, rd.location_at
      INTO v_status, v_attempts, v_locked_at, v_dropoff_code,
           v_donated_at, v_rest_minutes,
           v_target_loc, v_rider_loc, v_rider_at
      FROM mission m
      JOIN donor d ON d.user_id = m.donor_id
      JOIN rider rd ON rd.user_id = m.rider_id
     WHERE m.mission_id = p_mission_id AND m.rider_id = p_rider_id
       FOR UPDATE OF m;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'not_your_mission: % is not rider %''s', p_mission_id, p_rider_id USING ERRCODE = 'BR034';
    END IF;
    IF v_locked_at IS NOT NULL OR v_attempts >= 5 THEN
        RAISE EXCEPTION 'code_locked: mission % is locked after % wrong attempts', p_mission_id, v_attempts
              USING ERRCODE = 'BR039';
    END IF;
    IF v_status NOT IN ('returning', 'resting') THEN
        RAISE EXCEPTION 'wrong_stage: mission % is %', p_mission_id, v_status USING ERRCODE = 'BR031';
    END IF;
    IF v_status = 'resting' AND v_donated_at IS NOT NULL
       AND v_donated_at + make_interval(mins => v_rest_minutes) > now() THEN
        RAISE EXCEPTION 'rest_not_over: donor must complete rest before drop-off' USING ERRCODE = 'BR030';
    END IF;
    IF v_dropoff_code IS DISTINCT FROM btrim(p_code) THEN
        RAISE EXCEPTION 'code_mismatch: that is not the drop-off code' USING ERRCODE = 'BR032';
    END IF;
    IF v_rider_loc IS NOT NULL THEN
        IF v_rider_at IS NULL OR v_rider_at <= now() - interval '5 minutes' THEN
            RAISE EXCEPTION 'rider_gps_stale: refresh GPS before confirming drop-off'
                  USING ERRCODE = 'BR046';
        END IF;
        IF NOT ST_DWithin(v_rider_loc, v_target_loc, 350) THEN
            RAISE EXCEPTION 'rider_too_far: move within 350 m of drop-off point to confirm drop-off'
                  USING ERRCODE = 'BR046';
        END IF;
    END IF;

    -- A rider who enters the drop-off code straight from resting (after the timer) still gets the
    -- return leg quoted and recorded; resting -> completed must not skip the leg-2 trip/payout.
    IF v_status = 'resting' THEN
        SELECT ST_Distance(
                   coalesce(m.pickup_location,
                            donor_effective_location(d.home_location, d.current_location, d.current_location_at)),
                   h.location
               ),
               fr.rate_id
          INTO v_metres, v_rate
          FROM mission m
          JOIN donor d ON d.user_id = m.donor_id
          JOIN blood_request r USING (request_id)
          JOIN hospital h USING (hospital_id)
          CROSS JOIN LATERAL (SELECT rate_id FROM fare_rate ORDER BY effective_from DESC LIMIT 1) fr
         WHERE m.mission_id = p_mission_id;
        SELECT est_km, est_min INTO v_km, v_min FROM road_estimate(v_metres);
        v_fare := quote_fare(v_km, v_min);
        INSERT INTO trip (mission_id, leg_no, rate_id, direction, est_km, est_min, quoted_fare_bdt)
        VALUES (p_mission_id, 2, v_rate, 'return', v_km, v_min, v_fare)
        ON CONFLICT (mission_id, leg_no) DO NOTHING;
        UPDATE mission SET status = 'returning' WHERE mission_id = p_mission_id;
    END IF;

    UPDATE mission
       SET status = 'completed',
           dropoff_gps_bypass_at = CASE WHEN v_rider_loc IS NULL THEN now() ELSE dropoff_gps_bypass_at END,
           code_attempts = 0, code_locked_at = NULL
     WHERE mission_id = p_mission_id
    RETURNING status INTO p_status;

    INSERT INTO payout_entry (mission_id, leg_no, kind, amount_bdt)
    SELECT t.mission_id, 2, 'fare', t.quoted_fare_bdt
      FROM trip t
     WHERE t.mission_id = p_mission_id AND t.leg_no = 2
    ON CONFLICT DO NOTHING;
END $$;

-- ---------------------------------------------------------------- 7. v_ops_attention: ack every kind + GPS bypass
CREATE OR REPLACE VIEW v_ops_attention AS
SELECT 'late_approval' AS kind, r.request_id AS id,
       'Request ' || r.request_id || ' at ' || h.name || ' has waited without a decision' AS what,
       r.created_at AS since, r.hospital_id
  FROM blood_request r
  JOIN hospital h USING (hospital_id)
  JOIN requisition_slip s USING (slip_id)
 WHERE r.status = 'open' AND s.check_status IN ('needs_review', 'auto_verified')
   AND r.created_at < now() - make_interval(mins => CASE r.urgency
                                                     WHEN 'emergency' THEN 5
                                                     WHEN 'urgent' THEN 15
                                                     ELSE 60 END)
   AND NOT EXISTS (SELECT 1 FROM ops_ack oa
                    WHERE oa.kind = 'late_approval' AND oa.target_id = r.request_id)
UNION ALL
SELECT 'no_rider', m.mission_id,
       'Mission ' || m.mission_id || ' has had no rider for over 5 minutes',
       m.created_at, r.hospital_id
  FROM mission m JOIN blood_request r USING (request_id)
 WHERE m.rider_id IS NULL AND m.car_booked_at IS NULL
   AND m.ride_requested = true
   AND m.status IN ('reserved', 'en_route') AND m.created_at < now() - interval '5 minutes'
   AND NOT EXISTS (SELECT 1 FROM ops_ack oa
                    WHERE oa.kind = 'no_rider' AND oa.target_id = m.mission_id)
UNION ALL
SELECT 'stalled_trip', m.mission_id,
       'Mission ' || m.mission_id || ' has not moved in '
         || CASE WHEN m.status = 'at_hospital' THEN '90' ELSE '20' END || ' minutes',
       greatest(m.created_at, coalesce((SELECT max(e.changed_at) FROM mission_event e
                                         WHERE e.mission_id = m.mission_id), m.created_at)),
       r.hospital_id
  FROM mission m JOIN blood_request r USING (request_id)
 WHERE m.status IN ('en_route', 'at_hospital', 'returning')
   AND greatest(m.created_at, coalesce((SELECT max(e.changed_at) FROM mission_event e
                                         WHERE e.mission_id = m.mission_id), m.created_at))
       < now() - make_interval(mins => CASE WHEN m.status = 'at_hospital' THEN 90 ELSE 20 END)
   AND NOT EXISTS (SELECT 1 FROM ops_ack oa
                    WHERE oa.kind = 'stalled_trip' AND oa.target_id = m.mission_id)
UNION ALL
SELECT 'fare_help', m.mission_id,
       'Mission ' || m.mission_id || ' (request ' || r.request_id || ') asked for fare help and no fund covers it',
       m.created_at, r.hospital_id
  FROM mission m JOIN blood_request r USING (request_id)
 WHERE r.needs_fare_help = true
   AND m.fare_payer IS NULL
   AND m.status NOT IN ('completed', 'cancelled', 'failed_screening')
   AND NOT EXISTS (SELECT 1 FROM ops_ack oa
                    WHERE oa.kind = 'fare_help' AND oa.target_id = m.mission_id)
UNION ALL
SELECT 'unwell_donor', ci.check_in_id,
       'A donor said they felt unwell after donating (mission ' || dn.mission_id || ')',
       ci.created_at, r.hospital_id
  FROM check_in ci
  JOIN donation dn USING (donation_id)
  JOIN mission m ON m.mission_id = dn.mission_id
  JOIN blood_request r USING (request_id)
 WHERE ci.feeling = 'unwell'
   AND NOT EXISTS (SELECT 1 FROM ops_ack oa
                    WHERE oa.kind = 'unwell_donor' AND oa.target_id = ci.check_in_id)
UNION ALL
SELECT 'call_waiting', rc.relay_id,
       'Somebody pressed call me on request ' || rc.request_id || ' (the number is on the calls list)',
       rc.created_at, r.hospital_id
  FROM relay_call rc JOIN blood_request r USING (request_id)
 WHERE rc.done_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM ops_ack oa
                    WHERE oa.kind = 'call_waiting' AND oa.target_id = rc.relay_id)
UNION ALL
SELECT 'blocked_number', u.user_id,
       'Number ' || u.phone || ' is blocked after reports',
       u.created_at, NULL::int
  FROM app_user u
 WHERE u.is_blocked
   AND NOT EXISTS (SELECT 1 FROM ops_ack oa
                    WHERE oa.kind = 'blocked_number' AND oa.target_id = u.user_id)
UNION ALL
SELECT 'code_locked', m.mission_id,
       'Mission ' || m.mission_id || ' locked after ' || m.code_attempts || ' failed code attempts',
       m.code_locked_at, r.hospital_id
  FROM mission m JOIN blood_request r USING (request_id)
 WHERE m.code_locked_at IS NOT NULL
   AND m.status NOT IN ('completed', 'cancelled', 'failed_screening')
   AND NOT EXISTS (SELECT 1 FROM ops_ack oa
                    WHERE oa.kind = 'code_locked' AND oa.target_id = m.mission_id)
UNION ALL
SELECT 'collusion_pair', max(m.mission_id),
       'Rider ' || m.rider_id || ' and donor ' || m.donor_id || ' paired ' || count(*) || ' times in 30 days',
       max(m.created_at), max(r.hospital_id)
  FROM mission m JOIN blood_request r USING (request_id)
 WHERE m.rider_id IS NOT NULL
   AND m.created_at > now() - interval '30 days'
 GROUP BY m.rider_id, m.donor_id
HAVING count(*) >= 2
   AND NOT EXISTS (SELECT 1 FROM ops_ack oa
                    WHERE oa.kind = 'collusion_pair' AND oa.target_id = max(m.mission_id))
UNION ALL
SELECT 'tele_recruit_needed', r.request_id,
       'Request ' || r.request_id || ' (' || r.blood_group || ' ' || r.component || ') needs tele-recruitment at ' || h.name,
       coalesce(r.last_wave_at, r.created_at), r.hospital_id
  FROM blood_request r
  JOIN hospital h USING (hospital_id)
  JOIN requisition_slip s USING (slip_id)
 WHERE r.status = 'searching'
   AND s.check_status = 'verified'
   AND r.needed_by > now()
   AND NOT EXISTS (
       SELECT 1 FROM mission m
        WHERE m.request_id = r.request_id
          AND m.status NOT IN ('cancelled', 'failed_screening')
   )
   AND (r.search_round >= 2 OR r.created_at < now() - interval '15 minutes')
   AND NOT EXISTS (SELECT 1 FROM ops_ack oa
                    WHERE oa.kind = 'tele_recruit_needed' AND oa.target_id = r.request_id)
UNION ALL
SELECT 'gps_bypass', m.mission_id,
       'Mission ' || m.mission_id || ' confirmed '
         || CASE WHEN m.pickup_gps_bypass_at IS NOT NULL AND m.dropoff_gps_bypass_at IS NOT NULL
                 THEN 'pickup and drop-off'
                 WHEN m.pickup_gps_bypass_at IS NOT NULL THEN 'pickup'
                 ELSE 'drop-off' END
         || ' with no rider GPS fix',
       coalesce(m.dropoff_gps_bypass_at, m.pickup_gps_bypass_at), r.hospital_id
  FROM mission m JOIN blood_request r USING (request_id)
 WHERE (m.pickup_gps_bypass_at IS NOT NULL OR m.dropoff_gps_bypass_at IS NOT NULL)
   AND m.status NOT IN ('completed', 'cancelled', 'failed_screening')
   AND NOT EXISTS (SELECT 1 FROM ops_ack oa
                    WHERE oa.kind = 'gps_bypass' AND oa.target_id = m.mission_id);

INSERT INTO schema_version (version) VALUES ('0022_flow_safety') ON CONFLICT DO NOTHING;
