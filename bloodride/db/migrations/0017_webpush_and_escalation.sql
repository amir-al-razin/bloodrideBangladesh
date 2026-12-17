-- Wave 9B: the automated 60-second escalation worker and browser (VAPID) web push.
--
--   1. escalation timestamps on blood_request so widening and the one-shot stall alert survive a
--      restart and cannot fire twice (last_widened_at, stall_notified_at)
--   2. an explicit rider claim timestamp on mission, so "the rider never showed up" does not have to
--      be inferred from mission_event (which only records status moves)
--   3. webpush in device_push_token: the W3C endpoint is the token, and the two subscription keys
--      are stored beside it
--   4. sms_outbox: what the sandbox SMS provider would have sent, so a test and /api/dev/state can
--      inspect the deep link. The number is masked; an OTP is never written here
--   5. the rules themselves: which requests to widen, which to flag as stalled, and how an abandoned
--      rider claim is released without breaking the forward-only mission status trigger
--   6. accept_mission is replaced so every new claim stamps rider_claimed_at
--
-- Every statement is re-runnable. schema_version records the file at the end.
-- Owner: see docs/packages.json

-- ---------------------------------------------------------------
-- 1. blood_request: when the last widening happened, and when ops was told it was stalled.
--    Both are nullable, so existing rows keep working and the worker reads them as "never".
-- ---------------------------------------------------------------
ALTER TABLE blood_request
  ADD COLUMN IF NOT EXISTS last_widened_at   timestamptz,
  ADD COLUMN IF NOT EXISTS stall_notified_at timestamptz;

CREATE INDEX IF NOT EXISTS blood_request_stalled_idx
    ON blood_request (request_id)
    WHERE status = 'searching' AND stall_notified_at IS NULL;

-- ---------------------------------------------------------------
-- 2. mission: the moment a rider claimed the trip. accept_mission stamps it below; the release
--    routine reads it. rider_released_at is the audit trail of an abandoned claim.
-- ---------------------------------------------------------------
ALTER TABLE mission
  ADD COLUMN IF NOT EXISTS rider_claimed_at  timestamptz,
  ADD COLUMN IF NOT EXISTS rider_released_at timestamptz;

-- ---------------------------------------------------------------
-- 3. device_push_token: a browser PushSubscription is an endpoint (unique, stored as the token)
--    plus two keys. 'webpush' is the platform the PWA uses; 'web' stays for older rows.
-- ---------------------------------------------------------------
ALTER TABLE device_push_token
  ADD COLUMN IF NOT EXISTS p256dh text,
  ADD COLUMN IF NOT EXISTS auth   text;

ALTER TABLE device_push_token DROP CONSTRAINT IF EXISTS device_push_token_platform_check;
ALTER TABLE device_push_token
  ADD CONSTRAINT device_push_token_platform_check
  CHECK (platform IN ('android', 'ios', 'web', 'webpush'));

-- ---------------------------------------------------------------
-- 4. sms_outbox: in sandbox mode the SMS provider sends nothing, so the message is kept here.
--    phone_masked is the same 01711***111 shape the log uses. A verification code never reaches
--    this table: only donor alert messages call record_alert_sms.
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sms_outbox (
    outbox_id    bigserial PRIMARY KEY,
    phone_masked text NOT NULL,
    body         text NOT NULL,
    purpose      text NOT NULL DEFAULT 'donor_alert',
    request_id   int REFERENCES blood_request ON DELETE CASCADE,
    round_no     int,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sms_outbox_request_idx
    ON sms_outbox (request_id, created_at DESC);

GRANT SELECT ON sms_outbox TO bloodride_ops;
GRANT USAGE, SELECT ON SEQUENCE sms_outbox_outbox_id_seq TO bloodride_ops;

-- ---------------------------------------------------------------
-- 5a. escalation_widen_candidates: approved, still searching, still short of bags, and the last
--     round went out longer ago than p_minutes. Round maths lives here so the API cannot drift.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION escalation_widen_candidates(
    p_max_round int DEFAULT 4,
    p_minutes int DEFAULT 8)
RETURNS TABLE (request_id int, next_round int)
LANGUAGE sql STABLE AS $$
    SELECT r.request_id, r.search_round + 1
      FROM blood_request r
      JOIN requisition_slip s USING (slip_id)
     WHERE r.status = 'searching'
       AND s.check_status = 'verified'
       AND r.search_round < p_max_round
       AND r.needed_by > now()
       AND coalesce(r.last_wave_at, s.reviewed_at, r.created_at)
           < now() - make_interval(mins => p_minutes)
       AND (SELECT count(*) FROM mission m
             WHERE m.request_id = r.request_id
               AND m.status NOT IN ('cancelled', 'failed_screening')) < r.bags_needed
     ORDER BY r.request_id
$$;

-- ---------------------------------------------------------------
-- 5b. escalation_stalled_requests: searching for p_minutes with nobody reserved, and ops has not
--     been told yet. The WHERE clause sets stall_notified_at in the same statement, so two workers
--     cannot both claim the same row.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION escalation_stalled_requests(p_minutes int DEFAULT 20)
RETURNS TABLE (request_id int)
LANGUAGE plpgsql AS $$
BEGIN
    RETURN QUERY
    WITH stalled AS (
        UPDATE blood_request r
           SET stall_notified_at = now()
         WHERE r.status = 'searching'
           AND r.stall_notified_at IS NULL
           AND r.needed_by > now()
           AND coalesce(
                   (SELECT s.reviewed_at FROM requisition_slip s WHERE s.slip_id = r.slip_id),
                   r.created_at
               ) < now() - make_interval(mins => p_minutes)
           AND NOT EXISTS (
               SELECT 1 FROM mission m
                WHERE m.request_id = r.request_id
                  AND m.status NOT IN ('cancelled', 'failed_screening')
           )
        RETURNING r.request_id
    )
    SELECT stalled.request_id FROM stalled;
END $$;

-- ---------------------------------------------------------------
-- 5c. release_abandoned_ride_claims: an escorter claimed the trip, never confirmed the pickup, and
--     their phone has not sent a fix for p_gps_minutes. Put the mission back on the open board.
--
--     What this may NOT do: move mission.status backwards. trg_log_status_change refuses
--     en_route -> reserved (BR005). So the mission stays en_route and only the rider link is
--     cleared; rider_candidates and the rider console already accept an unassigned en_route row.
--     The leg-1 trip row is removed because accept_mission inserts a fresh one (PK mission_id,
--     leg_no) and no payout can exist before arrival. The one-time codes are cleared with it.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION release_abandoned_ride_claims(
    p_timeout_minutes int DEFAULT 25,
    p_gps_minutes int DEFAULT 15)
RETURNS TABLE (mission_id int, request_id int)
LANGUAGE plpgsql AS $$
BEGIN
    RETURN QUERY
    WITH abandoned AS (
        SELECT m.mission_id
          FROM mission m
          JOIN rider rd ON rd.user_id = m.rider_id
         WHERE m.status = 'en_route'
           AND m.pickup_at IS NULL
           AND m.rider_id IS NOT NULL
           AND coalesce(
                   m.rider_claimed_at,
                   (SELECT max(e.changed_at) FROM mission_event e
                     WHERE e.mission_id = m.mission_id AND e.to_status = 'en_route'),
                   m.created_at
               ) < now() - make_interval(mins => p_timeout_minutes)
           AND (rd.location_at IS NULL
                OR rd.location_at < now() - make_interval(mins => p_gps_minutes))
         FOR UPDATE OF m SKIP LOCKED
    ),
    dropped_trips AS (
        DELETE FROM trip t
         WHERE t.leg_no = 1
           AND t.mission_id IN (SELECT a.mission_id FROM abandoned a)
           AND NOT EXISTS (SELECT 1 FROM payout_entry pe
                            WHERE pe.mission_id = t.mission_id AND pe.leg_no = t.leg_no)
    ),
    released AS (
        UPDATE mission m
           SET rider_id = NULL,
               rider_claimed_at = NULL,
               rider_released_at = now(),
               pickup_code = NULL,
               dropoff_code = NULL,
               arrival_code = NULL
          FROM abandoned a
         WHERE m.mission_id = a.mission_id
        RETURNING m.mission_id, m.request_id
    )
    SELECT released.mission_id, released.request_id FROM released;
END $$;

-- ---------------------------------------------------------------
-- 6. accept_mission, same contract as 0015, plus rider_claimed_at (and a cleared release stamp).
--    Every other line is unchanged, including the "one rider wins" row lock.
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE accept_mission(
    p_mission_id int, p_rider_id int,
    INOUT p_pickup_code char(4) DEFAULT NULL, INOUT p_dropoff_code char(4) DEFAULT NULL,
    INOUT p_arrival_code char(4) DEFAULT NULL,
    INOUT p_fare_bdt int DEFAULT NULL, INOUT p_est_km numeric DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status text;
    v_rider  int;
    v_metres double precision;
    v_min    int;
    v_rate   int;
BEGIN
    SELECT status, rider_id INTO v_status, v_rider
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
    IF EXISTS (SELECT 1 FROM mission m JOIN blood_request r USING (request_id)
                WHERE m.mission_id = p_mission_id AND r.status IN ('cancelled', 'closed', 'expired')) THEN
        RAISE EXCEPTION 'request_closed: the request behind mission % is closed', p_mission_id
              USING ERRCODE = 'BR006';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM rider WHERE user_id = p_rider_id AND on_duty) THEN
        RAISE EXCEPTION 'rider_not_available: % is not on duty', p_rider_id USING ERRCODE = 'BR023';
    END IF;
    IF EXISTS (SELECT 1 FROM mission a WHERE a.rider_id = p_rider_id
                AND a.status NOT IN ('completed', 'cancelled', 'failed_screening')) THEN
        RAISE EXCEPTION 'rider_busy: % already has an active trip', p_rider_id USING ERRCODE = 'BR024';
    END IF;

    SELECT ST_Distance(
               donor_effective_location(d.home_location, d.current_location, d.current_location_at),
               h.location
           ),
           fr.rate_id
      INTO v_metres, v_rate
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
           rider_claimed_at = now(), rider_released_at = NULL
     WHERE mission_id = p_mission_id;
END $$;

-- ---------------------------------------------------------------
-- 7. Grants for the new table (the API connects as the owner; roles.sql defines these roles).
-- ---------------------------------------------------------------
GRANT SELECT, INSERT ON sms_outbox TO bloodride_ops;

INSERT INTO schema_version (version)
VALUES ('0017_webpush_and_escalation')
ON CONFLICT DO NOTHING;
