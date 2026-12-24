-- 0020_sim_bug_fixes.sql
-- Fixes discovered during the real-life Dhaka chaos simulation (S-4, S-5, S-7, S-11, S-12, S-14):
--   S-4:  Allow escorted missions marked not_today (cancelled) or cannot_accept (failed_screening)
--         after reaching the hospital to unlock their return ride home (no 20-min rest lock).
--   S-5:  Normalize Bengali digits, bidi/zero-width chars, and spelled-out English/Bangla digit-word
--         runs inside send_message() so masked chat cannot leak phone numbers.
--   S-7:  Stamp pickup_location on accept_mission, compare confirm_dropoff() against
--         coalesce(m.pickup_location, donor_effective_location(...)), and reject stale (>5 min)
--         reported GPS fixes with BR046 rider_gps_stale instead of bypassing the geofence.
--   S-11: Teach auto_check_slip() Bengali blood groups, digits, month names, hospital names,
--         and BMDC/registration labels.
--   S-12: Introduce dhaka_today() and replace bare current_date in all 11 public SQL functions
--         so UTC-default Postgres servers behave identically between 00:00 and 05:59 Asia/Dhaka.
--   S-14: Allow realistic Dhaka CNG/car vouchers up to GREATEST(2 * quote_fare, 500) BDT.

-- ---------------------------------------------------------------
-- S-12: Dhaka calendar date helper (UTC+6, no DST)
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION dhaka_today() RETURNS date
LANGUAGE sql STABLE AS $$
    SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date
$$;

-- ---------------------------------------------------------------
-- S-4: Track return eligibility for escorted non-donation counter outcomes
-- ---------------------------------------------------------------
ALTER TABLE mission
  ADD COLUMN IF NOT EXISTS return_eligible boolean NOT NULL DEFAULT false;

-- Allow cancelled / failed_screening -> returning ONLY when return_eligible = true.
CREATE OR REPLACE FUNCTION log_status_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.status = OLD.status THEN
            RETURN NULL;
        END IF;
        IF OLD.status = 'completed' THEN
            RAISE EXCEPTION 'status_backwards: mission % is already %', OLD.mission_id, OLD.status
                  USING ERRCODE = 'BR005';
        END IF;
        IF OLD.status IN ('failed_screening', 'cancelled') THEN
            IF NOT (NEW.status = 'returning' AND NEW.return_eligible) THEN
                RAISE EXCEPTION 'status_backwards: mission % is already %', OLD.mission_id, OLD.status
                      USING ERRCODE = 'BR005';
            END IF;
        ELSIF NEW.status NOT IN ('failed_screening', 'cancelled')
           AND mission_status_rank(NEW.status) <= mission_status_rank(OLD.status) THEN
            RAISE EXCEPTION 'status_backwards: mission % cannot go from % to %',
                  OLD.mission_id, OLD.status, NEW.status
                  USING ERRCODE = 'BR005';
        END IF;
    END IF;

    INSERT INTO mission_event (mission_id, seq, from_status, to_status)
    SELECT NEW.mission_id,
           coalesce(max(seq), 0) + 1,
           CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END,
           NEW.status
      FROM mission_event WHERE mission_id = NEW.mission_id;
    RETURN NULL;
END $$;

-- ---------------------------------------------------------------
-- S-4 + S-12: record_outcome marks escorted not_today / cannot_accept as return_eligible
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE record_outcome(
    p_mission_id int, p_staff_id int, p_outcome text,
    INOUT p_status text DEFAULT NULL, INOUT p_donation_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status      text;
    v_donor       int;
    v_hospital    int;
    v_req_id      int;
    v_req_status  text;
    v_bags        int;
    v_backup_id   int;
    v_active      int;
    v_travel_mode text;
    v_rider_id    int;
    v_return_ok   boolean;
BEGIN
    IF p_outcome NOT IN ('donated', 'not_today', 'cannot_accept') THEN
        RAISE EXCEPTION 'bad_outcome: % (donated, not_today, cannot_accept)', p_outcome USING ERRCODE = 'BR031';
    END IF;

    SELECT m.request_id INTO v_req_id
      FROM mission m WHERE m.mission_id = p_mission_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;

    SELECT status, bags_needed INTO v_req_status, v_bags
      FROM blood_request WHERE request_id = v_req_id FOR UPDATE;

    SELECT m.status, m.donor_id, r.hospital_id, m.travel_mode, m.rider_id
      INTO v_status, v_donor, v_hospital, v_travel_mode, v_rider_id
      FROM mission m JOIN blood_request r USING (request_id)
     WHERE m.mission_id = p_mission_id
       FOR UPDATE OF m;

    IF NOT EXISTS (SELECT 1 FROM app_user u LEFT JOIN hospital_staff hs ON hs.user_id = u.user_id
                    WHERE u.user_id = p_staff_id
                      AND (u.account_type = 'admin' OR hs.hospital_id = v_hospital)) THEN
        RAISE EXCEPTION 'not_your_hospital: staff % cannot record an outcome at %', p_staff_id, v_hospital
              USING ERRCODE = 'BR035';
    END IF;
    IF v_status <> 'at_hospital' THEN
        RAISE EXCEPTION 'wrong_stage: mission % is %, not at the counter', p_mission_id, v_status
              USING ERRCODE = 'BR031';
    END IF;

    IF p_outcome = 'donated' THEN
        INSERT INTO donation (donor_id, mission_id, donated_on, source)
        VALUES (v_donor, p_mission_id, dhaka_today(), 'bloodride')
        ON CONFLICT (mission_id) DO NOTHING
        RETURNING donation_id INTO p_donation_id;
        IF p_donation_id IS NULL THEN
            SELECT donation_id INTO p_donation_id FROM donation WHERE mission_id = p_mission_id;
        END IF;
        UPDATE mission SET status = 'resting', donated_at = now(), return_eligible = false
         WHERE mission_id = p_mission_id
        RETURNING status INTO p_status;
    ELSE
        v_return_ok := (v_travel_mode = 'escorted' AND v_rider_id IS NOT NULL);
        IF p_outcome = 'not_today' THEN
            UPDATE mission
               SET status = 'cancelled',
                   return_eligible = v_return_ok
             WHERE mission_id = p_mission_id
            RETURNING status INTO p_status;
        ELSE
            UPDATE mission
               SET status = 'failed_screening',
                   return_eligible = v_return_ok
             WHERE mission_id = p_mission_id
            RETURNING status INTO p_status;
            UPDATE donor SET is_available = false WHERE user_id = v_donor;
            INSERT INTO health_verdict (donor_id, verdict, wait_until, valid_until, decided_at)
            VALUES (v_donor, 'cannot', NULL, NULL, now())
            ON CONFLICT (donor_id) DO UPDATE
               SET verdict = 'cannot', wait_until = NULL, valid_until = NULL, decided_at = now();
        END IF;

        UPDATE donor_alert
           SET response = 'declined', responded_at = now()
         WHERE request_id = v_req_id AND donor_id = v_donor;

        SELECT a.donor_id INTO v_backup_id
          FROM donor_alert a
          JOIN donor d ON d.user_id = a.donor_id
         WHERE a.request_id = v_req_id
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
            VALUES (v_req_id, v_backup_id, crypto_pin4());

            UPDATE donor_alert
               SET response = 'accepted', responded_at = now(), seen_at = coalesce(seen_at, now())
             WHERE request_id = v_req_id AND donor_id = v_backup_id;
        END IF;

        SELECT count(*) INTO v_active
          FROM mission
         WHERE request_id = v_req_id
           AND status NOT IN ('cancelled', 'failed_screening');

        IF v_req_status IN ('filled', 'searching') THEN
            UPDATE blood_request
               SET status = CASE WHEN v_active >= v_bags THEN 'filled' ELSE 'searching' END
             WHERE request_id = v_req_id;
        END IF;

        PERFORM pg_notify('live_board', v_req_id::text);
    END IF;
END $$;

-- ---------------------------------------------------------------
-- S-4: unlock_return allows escorted arrived missions after not_today / cannot_accept
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE unlock_return(
    p_mission_id int,
    INOUT p_status text DEFAULT NULL, INOUT p_fare_bdt int DEFAULT NULL,
    INOUT p_minutes_left int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status      text;
    v_donated     timestamptz;
    v_rest        int;
    v_return_ok   boolean;
    v_travel_mode text;
    v_rider_id    int;
    v_donor_id    int;
    v_pickup_at   timestamptz;
    v_arrived     boolean;
    v_metres      double precision;
    v_km          numeric;
    v_min         int;
    v_rate        int;
BEGIN
    SELECT status, donated_at, rest_minutes, return_eligible, travel_mode, rider_id, donor_id, pickup_at
      INTO v_status, v_donated, v_rest, v_return_ok, v_travel_mode, v_rider_id, v_donor_id, v_pickup_at
      FROM mission WHERE mission_id = p_mission_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;

    IF v_status = 'returning' THEN
        SELECT quoted_fare_bdt INTO p_fare_bdt FROM trip WHERE mission_id = p_mission_id AND leg_no = 2;
        p_status := 'returning';
        p_minutes_left := 0;
        RETURN;
    END IF;

    IF v_status = 'resting' THEN
        p_minutes_left := greatest(0, ceil(extract(epoch FROM (v_donated + make_interval(mins => v_rest) - now())) / 60)::int);
        IF p_minutes_left > 0 THEN
            RAISE EXCEPTION 'rest_not_over: % minutes of rest left', p_minutes_left USING ERRCODE = 'BR030';
        END IF;
    ELSIF v_status IN ('cancelled', 'failed_screening') THEN
        SELECT EXISTS (
            SELECT 1 FROM mission_event e
             WHERE e.mission_id = p_mission_id AND e.to_status = 'at_hospital'
        ) INTO v_arrived;
        IF NOT (v_return_ok AND v_travel_mode = 'escorted' AND v_rider_id IS NOT NULL AND v_arrived) THEN
            RAISE EXCEPTION 'wrong_stage: mission % is %', p_mission_id, v_status USING ERRCODE = 'BR031';
        END IF;
        IF EXISTS (SELECT 1 FROM mission m2
                    WHERE m2.rider_id = v_rider_id
                      AND m2.mission_id <> p_mission_id
                      AND m2.status NOT IN ('completed', 'cancelled', 'failed_screening')) THEN
            RAISE EXCEPTION 'rider_busy: rider % already has another active trip', v_rider_id USING ERRCODE = 'BR024';
        END IF;
        IF EXISTS (SELECT 1 FROM mission m2
                    WHERE m2.donor_id = v_donor_id
                      AND m2.mission_id <> p_mission_id
                      AND m2.status NOT IN ('completed', 'cancelled', 'failed_screening')) THEN
            RAISE EXCEPTION 'donor_busy: donor % already has another active mission', v_donor_id USING ERRCODE = 'BR031';
        END IF;
        p_minutes_left := 0;
    ELSE
        RAISE EXCEPTION 'wrong_stage: mission % is %', p_mission_id, v_status USING ERRCODE = 'BR031';
    END IF;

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
    p_fare_bdt := quote_fare(v_km, v_min);

    INSERT INTO trip (mission_id, leg_no, rate_id, direction, est_km, est_min, quoted_fare_bdt)
    VALUES (p_mission_id, 2, v_rate, 'return', v_km, v_min, p_fare_bdt)
    ON CONFLICT (mission_id, leg_no) DO NOTHING;

    UPDATE mission SET status = 'returning' WHERE mission_id = p_mission_id
    RETURNING status INTO p_status;
END $$;

-- ---------------------------------------------------------------
-- S-5: Masked-chat PII filter blocks Bangla digits, bidi chars, and digit-word runs
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE send_message(
    p_request_id int, p_from_user int, p_body text, INOUT p_message_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status text;
    v_ok     boolean;
    v_norm   text;
    v_digits text;
    v_words  text;
BEGIN
    SELECT status INTO v_status FROM blood_request WHERE request_id = p_request_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'request_not_found: %', p_request_id USING ERRCODE = 'BR003';
    END IF;
    IF v_status IN ('closed', 'cancelled', 'expired') THEN
        RAISE EXCEPTION 'request_closed: request % is %', p_request_id, v_status USING ERRCODE = 'BR006';
    END IF;
    SELECT EXISTS (SELECT 1 FROM blood_request r
                    WHERE r.request_id = p_request_id AND r.requester_id = p_from_user)
        OR EXISTS (SELECT 1 FROM donor_alert a
                    WHERE a.request_id = p_request_id AND a.donor_id = p_from_user
                      AND a.response IN ('accepted', 'backup'))
      INTO v_ok;
    IF NOT v_ok THEN
        RAISE EXCEPTION 'not_on_request: user % is not part of request %', p_from_user, p_request_id
              USING ERRCODE = 'BR025';
    END IF;

    -- Normalize Bengali digits (০-৯ -> 0-9) and strip zero-width/bidi control characters.
    v_norm := translate(coalesce(p_body, ''), '০১২৩৪৫৬৭৮৯', '0123456789');
    v_norm := regexp_replace(v_norm, '[\u200b-\u200f\u202a-\u202e\ufeff]+', '', 'g');

    -- Direct / punctuated digit check.
    v_digits := regexp_replace(v_norm, '[\s.\-()+_,/]+', '', 'g');
    IF v_digits ~ '01[3-9][0-9]{8}' OR v_digits ~ '[0-9]{8,}' THEN
        RAISE EXCEPTION 'phone_in_message: phone numbers are not allowed in masked chat'
              USING ERRCODE = 'BR045';
    END IF;

    -- Spelled-out English and Bangla digit-word sequence check (blocks runs of 7+ digit tokens).
    v_words := lower(v_norm);
    v_words := regexp_replace(v_words, '[\s.\-()+_,/:;]+', ' ', 'g');
    SELECT string_agg(
        CASE tok
            WHEN 'zero' THEN 'D' WHEN 'oh' THEN 'D' WHEN 'শূন্য' THEN 'D' WHEN 'শুন্য' THEN 'D'
            WHEN 'one' THEN 'D' WHEN 'এক' THEN 'D'
            WHEN 'two' THEN 'D' WHEN 'দুই' THEN 'D'
            WHEN 'three' THEN 'D' WHEN 'তিন' THEN 'D'
            WHEN 'four' THEN 'D' WHEN 'চার' THEN 'D'
            WHEN 'five' THEN 'D' WHEN 'পাঁচ' THEN 'D' WHEN 'পাচ' THEN 'D'
            WHEN 'six' THEN 'D' WHEN 'ছয়' THEN 'D' WHEN 'ছয়' THEN 'D'
            WHEN 'seven' THEN 'D' WHEN 'সাত' THEN 'D'
            WHEN 'eight' THEN 'D' WHEN 'আট' THEN 'D'
            WHEN 'nine' THEN 'D' WHEN 'নয়' THEN 'D' WHEN 'নয়' THEN 'D'
            ELSE CASE WHEN tok ~ '^[0-9]$' THEN 'D' ELSE ' ' END
        END, ''
    ) INTO v_words
      FROM regexp_split_to_table(btrim(v_words), '\s+') AS tok;

    IF coalesce(v_words, '') ~ 'D{7,}' THEN
        RAISE EXCEPTION 'phone_in_message: phone numbers are not allowed in masked chat'
              USING ERRCODE = 'BR045';
    END IF;

    INSERT INTO message (request_id, from_user_id, body)
    VALUES (p_request_id, p_from_user, btrim(p_body))
    RETURNING message_id INTO p_message_id;
END $$;

-- ---------------------------------------------------------------
-- S-7: Stamp pickup_location on accept_mission; fix confirm_dropoff & stale GPS check
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE accept_mission(
    p_mission_id int, p_rider_id int,
    INOUT p_pickup_code char(4) DEFAULT NULL, INOUT p_dropoff_code char(4) DEFAULT NULL,
    INOUT p_arrival_code char(4) DEFAULT NULL,
    INOUT p_fare_bdt int DEFAULT NULL, INOUT p_est_km numeric DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status     text;
    v_rider      int;
    v_pickup_loc geography;
    v_metres     double precision;
    v_min        int;
    v_rate       int;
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

    UPDATE mission
       SET status = 'completed', code_attempts = 0, code_locked_at = NULL
     WHERE mission_id = p_mission_id
    RETURNING status INTO p_status;

    INSERT INTO payout_entry (mission_id, leg_no, kind, amount_bdt)
    SELECT t.mission_id, 2, 'fare', t.quoted_fare_bdt
      FROM trip t
     WHERE t.mission_id = p_mission_id AND t.leg_no = 2
    ON CONFLICT DO NOTHING;
END $$;

-- ---------------------------------------------------------------
-- S-14: Raise CNG/car voucher ceiling to GREATEST(2 * quote_fare, 500) BDT
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE approve_ride_voucher(
    p_mission_id int,
    p_actor_id int,
    INOUT p_max_bdt int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_req_id      int;
    v_metres      double precision;
    v_km          numeric;
    v_min         int;
    v_round_trip  int;
    v_cap         int;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM app_user WHERE user_id = p_actor_id AND account_type = 'admin') THEN
        RAISE EXCEPTION 'not_ops: user % may not approve ride vouchers', p_actor_id USING ERRCODE = 'BR035';
    END IF;

    SELECT m.request_id,
           ST_Distance(
               coalesce(m.pickup_location,
                        donor_effective_location(d.home_location, d.current_location, d.current_location_at)),
               h.location
           )
      INTO v_req_id, v_metres
      FROM mission m
      JOIN donor d ON d.user_id = m.donor_id
      JOIN blood_request r ON r.request_id = m.request_id
      JOIN hospital h ON h.hospital_id = r.hospital_id
     WHERE m.mission_id = p_mission_id
       FOR UPDATE OF m;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;

    SELECT est_km, est_min INTO v_km, v_min FROM road_estimate(v_metres);
    v_round_trip := 2 * quote_fare(v_km, v_min);
    v_cap := greatest(v_round_trip, 500);
    IF p_max_bdt IS NOT NULL THEN
        IF p_max_bdt <= 0 THEN
            RAISE EXCEPTION 'bad_amount: voucher cap must be positive' USING ERRCODE = 'BR043';
        END IF;
        p_max_bdt := least(p_max_bdt, v_cap);
    ELSE
        p_max_bdt := v_round_trip;
    END IF;

    UPDATE mission
       SET voucher_approved_at = now(),
           voucher_max_bdt     = p_max_bdt,
           car_booked_at       = coalesce(car_booked_at, now())
     WHERE mission_id = p_mission_id;

    PERFORM pg_notify('live_board', v_req_id::text);
END $$;

-- ---------------------------------------------------------------
-- S-11 + S-12: Bengali-aware auto_check_slip() using dhaka_today()
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION auto_check_slip(p_slip_id int, p_ocr_text text)
RETURNS TABLE (check_status text, failed_checks text[])
LANGUAGE plpgsql AS $$
DECLARE
    v_req    blood_request%ROWTYPE;
    v_hosp   text;
    v_txt    text;
    v_failed text[] := '{}';
    v_words  int;
    v_found  int;
    v_date   date;
    v_reg    text;
    v_comp   text;
    v_uhid   text;
    v_mon    int;
    v_yr     int;
    m        text[];
BEGIN
    SELECT * INTO v_req FROM blood_request WHERE slip_id = p_slip_id;
    SELECT name INTO v_hosp FROM hospital WHERE hospital_id = v_req.hospital_id;

    -- Normalize Bengali digits, dashes, and common Bengali hospital/blood-group/month tokens.
    -- Replace longer words/phrases BEFORE single-letter tokens (বি, এ, ও).
    v_txt := translate(coalesce(p_ocr_text, ''), '০১২৩৪৫৬৭৮৯', '0123456789');
    v_txt := replace(replace(v_txt, '−', '-'), '–', '-');
    v_txt := replace(v_txt, 'বিএমডিসি', 'BMDC');
    v_txt := replace(v_txt, 'রেজিস্ট্রেশন', 'REGISTRATION');
    v_txt := replace(v_txt, 'রেজি', 'REG');
    v_txt := replace(v_txt, 'নং', 'NO.');
    v_txt := replace(v_txt, 'ইউনাইটেড', 'UNITED');
    v_txt := replace(v_txt, 'ঢাকা মেডিকেল', 'DHAKA MEDICAL');
    v_txt := replace(v_txt, 'বাংলাদেশ মেডিকেল', 'BANGLADESH MEDICAL');
    v_txt := replace(v_txt, 'স্কয়ার', 'SQUARE');
    v_txt := replace(v_txt, 'স্কয়ার', 'SQUARE');
    v_txt := replace(v_txt, 'হসপিটাল', 'HOSPITAL');
    v_txt := replace(v_txt, 'হাসপাতাল', 'HOSPITAL');
    v_txt := replace(v_txt, 'মেডিকেল', 'MEDICAL');
    v_txt := replace(v_txt, 'কলেজ', 'COLLEGE');
    v_txt := replace(v_txt, 'জানুয়ারি', 'JAN');
    v_txt := replace(v_txt, 'জানুয়ারি', 'JAN');
    v_txt := replace(v_txt, 'ফেব্রুয়ারি', 'FEB');
    v_txt := replace(v_txt, 'ফেব্রুয়ারি', 'FEB');
    v_txt := replace(v_txt, 'মার্চ', 'MAR');
    v_txt := replace(v_txt, 'এপ্রিল', 'APR');
    v_txt := replace(v_txt, 'মে', 'MAY');
    v_txt := replace(v_txt, 'জুন', 'JUN');
    v_txt := replace(v_txt, 'জুলাই', 'JUL');
    v_txt := replace(v_txt, 'আগস্ট', 'AUG');
    v_txt := replace(v_txt, 'সেপ্টেম্বর', 'SEP');
    v_txt := replace(v_txt, 'অক্টোবর', 'OCT');
    v_txt := replace(v_txt, 'নভেম্বর', 'NOV');
    v_txt := replace(v_txt, 'ডিসেম্বর', 'DEC');
    v_txt := replace(v_txt, 'পজিটিভ', 'POSITIVE');
    v_txt := replace(v_txt, 'পজেটিভ', 'POSITIVE');
    v_txt := replace(v_txt, 'নেগেটিভ', 'NEGATIVE');
    v_txt := replace(v_txt, 'এবি', 'AB');
    v_txt := replace(v_txt, 'বি', 'B');
    v_txt := replace(v_txt, 'এ', 'A');
    v_txt := replace(v_txt, 'ও', 'O');

    v_txt := upper(v_txt);
    v_txt := regexp_replace(v_txt, '\s+', ' ', 'g');
    v_txt := regexp_replace(v_txt, '\(?\s*(POSITIVE|POS|\+\s*VE)\s*\)?', '+', 'g');
    v_txt := regexp_replace(v_txt, '\(?\s*(NEGATIVE|NEG|-\s*VE)\s*\)?', '-', 'g');
    v_txt := regexp_replace(v_txt, '(^|[^0-9A-Z])0\s*([+-])(?![0-9])', '\1O\2', 'g');
    v_txt := regexp_replace(v_txt, '(^|[^A-Z])(AB|A|B|O)\s*([+-])', '\1\2\3', 'g');

    -- 1. hospital: most of the name's longer words appear
    SELECT count(*), count(*) FILTER (WHERE position(w IN v_txt) > 0)
      INTO v_words, v_found
      FROM regexp_split_to_table(upper(v_hosp), '[^A-Z]+') AS w
     WHERE length(w) > 3;
    IF v_words = 0 OR v_found::numeric / v_words < 0.6 THEN
        v_failed := array_append(v_failed, 'hospital');
    END IF;

    -- 2. blood group, with a boundary so "AB+" does not count as "B+"
    IF v_txt !~ ('(^|[^A-Z])' || regexp_replace(v_req.blood_group, '([+])', '\\\1') || '([^A-Z0-9]|$)') THEN
        v_failed := array_append(v_failed, 'blood_group');
    END IF;

    -- 3a. dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy within [dhaka_today() - 14, dhaka_today() + 1]
    FOR m IN SELECT regexp_matches(v_txt, '([0-3]?[0-9])[/.-]([01]?[0-9])[/.-](20[0-9]{2})', 'g') LOOP
        BEGIN
            v_date := make_date(m[3]::int, m[2]::int, m[1]::int);
        EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
            CONTINUE;
        END;
        EXIT WHEN v_date BETWEEN dhaka_today() - 14 AND dhaka_today() + 1;
        v_date := NULL;
    END LOOP;

    -- 3b. dd/mm/yy, dd-mm-yy, dd.mm.yy
    IF v_date IS NULL THEN
        FOR m IN SELECT regexp_matches(v_txt, '(?:^|[^0-9])([0-3]?[0-9])[/.-]([01]?[0-9])[/.-]([0-9]{2})(?![0-9])', 'g') LOOP
            BEGIN
                v_date := make_date(2000 + m[3]::int, m[2]::int, m[1]::int);
            EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
                CONTINUE;
            END;
            EXIT WHEN v_date BETWEEN dhaka_today() - 14 AND dhaka_today() + 1;
            v_date := NULL;
        END LOOP;
    END IF;

    -- 3c. dd-MON-yyyy or dd-MON-yy
    IF v_date IS NULL THEN
        FOR m IN SELECT regexp_matches(
            v_txt,
            '([0-3]?[0-9])[-/.\s]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[-/.\s]+((?:20)?[0-9]{2})(?![0-9])',
            'g'
        ) LOOP
            v_mon := array_position(ARRAY['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'], m[2]);
            v_yr := CASE WHEN length(m[3]) = 2 THEN 2000 + m[3]::int ELSE m[3]::int END;
            BEGIN
                v_date := make_date(v_yr, v_mon, m[1]::int);
            EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
                CONTINUE;
            END;
            EXIT WHEN v_date BETWEEN dhaka_today() - 14 AND dhaka_today() + 1;
            v_date := NULL;
        END LOOP;
    END IF;

    IF v_date IS NULL THEN
        v_failed := array_append(v_failed, 'date');
    END IF;

    -- 4. doctor's BMDC registration number or hospital Emp. ID
    v_reg := substring(v_txt FROM '(?:BMDC|REG(?:ISTRATION)?|EMP\.?\s*ID)[^0-9A-Z]{0,12}(?:NO\.?)?[^0-9A-Z]{0,4}((?:[A-Z]-?)?[0-9]{3,6})');
    IF v_reg IS NULL THEN
        v_failed := array_append(v_failed, 'doctor_reg_no');
    END IF;

    -- 5. optional metadata extraction (component & UHID)
    v_comp := CASE
        WHEN v_txt ~ 'PLT[\s.]*APHERESIS|\bAPHERESIS\b' THEN 'plt_apheresis'
        WHEN v_txt ~ 'PLT[\s.]*CONC' THEN 'plt_conc'
        WHEN v_txt ~ '\b(RCC|PRBC)\b' THEN 'rcc'
        WHEN v_txt ~ '\bFFP\b' THEN 'ffp'
        WHEN v_txt ~ '\bCRYO\b' THEN 'cryo'
        WHEN v_txt ~ '\bPRP\b' THEN 'prp'
        WHEN v_txt ~ 'WHOLE\s*BLOOD' THEN 'whole_blood'
        ELSE NULL
    END;
    v_uhid := substring(v_txt FROM 'UHID[^0-9A-Z]{0,8}([0-9]{6,14})');

    UPDATE requisition_slip s
       SET check_status       = CASE WHEN cardinality(v_failed) = 0 THEN 'auto_verified' ELSE 'needs_review' END,
           issued_on          = coalesce(v_date, s.issued_on),
           doctor_reg_no      = coalesce(v_reg, s.doctor_reg_no),
           detected_component = coalesce(v_comp, s.detected_component),
           patient_uhid       = coalesce(v_uhid, s.patient_uhid)
     WHERE s.slip_id = p_slip_id
       AND s.check_status = 'needs_review';

    RETURN QUERY SELECT s.check_status, v_failed FROM requisition_slip s WHERE s.slip_id = p_slip_id;
END $$;

-- ---------------------------------------------------------------
-- S-12: Replace remaining bare current_date with dhaka_today()
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE accept_request(
    p_request_id int, p_donor_id int,
    INOUT p_result text DEFAULT NULL, INOUT p_mission_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status text;
    v_bags   int;
    v_resp   text;
    v_active int;
BEGIN
    SELECT status, bags_needed INTO v_status, v_bags
      FROM blood_request WHERE request_id = p_request_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'request_not_found: %', p_request_id USING ERRCODE = 'BR003';
    END IF;

    IF EXISTS (SELECT 1 FROM app_user u WHERE u.user_id = p_donor_id AND u.is_blocked) THEN
        RAISE EXCEPTION 'phone_blocked: donor % is blocked', p_donor_id USING ERRCODE = 'BR015';
    END IF;

    SELECT response INTO v_resp FROM donor_alert
     WHERE request_id = p_request_id AND donor_id = p_donor_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'alert_not_found: donor % was not alerted for request %', p_donor_id, p_request_id
              USING ERRCODE = 'BR004';
    END IF;
    IF v_resp <> 'pending' THEN
        RAISE EXCEPTION 'already_responded: donor % already answered %', p_donor_id, v_resp
              USING ERRCODE = 'BR007';
    END IF;
    IF v_status IN ('closed', 'cancelled', 'expired') THEN
        RAISE EXCEPTION 'request_closed: request % is %', p_request_id, v_status USING ERRCODE = 'BR006';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM health_verdict hv
                    WHERE hv.donor_id = p_donor_id
                      AND hv.verdict = 'can_donate'
                      AND (hv.valid_until IS NULL OR hv.valid_until >= dhaka_today())) THEN
        RAISE EXCEPTION 'health_not_cleared: donor % may not donate today', p_donor_id
              USING ERRCODE = 'BR020';
    END IF;

    SELECT count(*) INTO v_active FROM mission
     WHERE request_id = p_request_id AND status NOT IN ('failed_screening', 'cancelled');

    IF v_active < v_bags THEN
        INSERT INTO mission (request_id, donor_id)
        VALUES (p_request_id, p_donor_id)
        RETURNING mission_id INTO p_mission_id;
        UPDATE donor_alert SET response = 'accepted', responded_at = now(), seen_at = coalesce(seen_at, now())
         WHERE request_id = p_request_id AND donor_id = p_donor_id;
        IF v_active + 1 >= v_bags THEN
            UPDATE blood_request SET status = 'filled' WHERE request_id = p_request_id;
        END IF;
        p_result := 'accepted';
    ELSE
        UPDATE donor_alert SET response = 'backup', responded_at = now(), seen_at = coalesce(seen_at, now())
         WHERE request_id = p_request_id AND donor_id = p_donor_id;
        p_result := 'backup';
    END IF;
END $$;

CREATE OR REPLACE FUNCTION check_donor_eligibility() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_next  date;
    v_avail boolean;
BEGIN
    SELECT next_eligible_date, is_available INTO v_next, v_avail
      FROM donor WHERE user_id = NEW.donor_id;

    IF v_next IS NOT NULL AND v_next > dhaka_today() THEN
        RAISE EXCEPTION 'donor_not_eligible: donor % can donate again on %', NEW.donor_id, v_next
              USING ERRCODE = 'BR001';
    END IF;
    IF NOT v_avail THEN
        RAISE EXCEPTION 'donor_not_eligible: donor % is marked unavailable', NEW.donor_id
              USING ERRCODE = 'BR001';
    END IF;
    RETURN NEW;
END $$;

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
        INSERT INTO mission (request_id, donor_id)
        VALUES (p_request_id, v_backup_id)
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
       AND (hv.valid_until IS NULL OR hv.valid_until >= dhaka_today())
       AND d.is_available
       AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= dhaka_today())
       AND d.user_id <> r.requester_id
       AND NOT EXISTS (SELECT 1 FROM app_user u
                        WHERE u.user_id = d.user_id AND u.is_blocked)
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

CREATE OR REPLACE PROCEDURE record_temp_deferral(p_mission_id int, p_staff_id int, p_wait_days int)
LANGUAGE plpgsql AS $$
DECLARE
    v_donor    int;
    v_hospital int;
BEGIN
    IF p_wait_days IS NULL OR p_wait_days <= 0 OR p_wait_days > 365 THEN
        RAISE EXCEPTION 'bad_wait_days: wait_days must be between 1 and 365' USING ERRCODE = 'BR043';
    END IF;
    SELECT m.donor_id, r.hospital_id INTO v_donor, v_hospital
      FROM mission m JOIN blood_request r USING (request_id)
     WHERE m.mission_id = p_mission_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM app_user u LEFT JOIN hospital_staff hs ON hs.user_id = u.user_id
                    WHERE u.user_id = p_staff_id
                      AND (u.account_type = 'admin' OR hs.hospital_id = v_hospital)) THEN
        RAISE EXCEPTION 'not_your_hospital: staff % cannot defer donor at %', p_staff_id, v_hospital
              USING ERRCODE = 'BR035';
    END IF;
    IF EXISTS (SELECT 1 FROM health_verdict WHERE donor_id = v_donor AND verdict = 'cannot') THEN
        RETURN;
    END IF;
    INSERT INTO health_verdict (donor_id, verdict, wait_until, valid_until, decided_at)
    VALUES (v_donor, 'wait', dhaka_today() + p_wait_days, NULL, now())
    ON CONFLICT (donor_id) DO UPDATE
       SET verdict = 'wait', wait_until = dhaka_today() + p_wait_days, valid_until = NULL, decided_at = now();
END $$;

CREATE OR REPLACE PROCEDURE schedule_cohort_transfusion(
    p_cohort_id int, p_actor_id int,
    p_image_path text DEFAULT 'cohort.png', p_image_hash text DEFAULT NULL,
    INOUT p_request_id int DEFAULT NULL, INOUT p_donor_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_cohort    thalassemia_cohort%ROWTYPE;
    v_is_admin  boolean := false;
    v_is_staff  boolean := false;
    v_requester int;
    v_slip_id   int;
    v_dist_km   numeric(6, 2);
BEGIN
    SELECT * INTO v_cohort
      FROM thalassemia_cohort
     WHERE cohort_id = p_cohort_id AND active
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'cohort_not_found: %', p_cohort_id USING ERRCODE = 'BR003';
    END IF;

    SELECT (account_type = 'admin') INTO v_is_admin FROM app_user WHERE user_id = p_actor_id;
    v_is_admin := coalesce(v_is_admin, false);
    SELECT EXISTS (
        SELECT 1 FROM hospital_staff WHERE user_id = p_actor_id AND hospital_id = v_cohort.hospital_id
    ) INTO v_is_staff;
    IF NOT v_is_admin AND NOT v_is_staff THEN
        RAISE EXCEPTION 'not_allowed: user % cannot schedule cohort for hospital %',
              p_actor_id, v_cohort.hospital_id USING ERRCODE = 'BR008';
    END IF;

    IF EXISTS (SELECT 1 FROM app_user WHERE phone = v_cohort.patient_phone AND is_blocked) THEN
        RAISE EXCEPTION 'phone_blocked: % may not send requests', v_cohort.patient_phone USING ERRCODE = 'BR015';
    END IF;
    SELECT user_id INTO v_requester FROM app_user WHERE phone = v_cohort.patient_phone;
    IF NOT FOUND THEN
        INSERT INTO app_user (full_name, phone, account_type)
        VALUES (v_cohort.patient_name, v_cohort.patient_phone, 'guest')
        RETURNING user_id INTO v_requester;
    END IF;

    INSERT INTO requisition_slip (
        image_path, image_hash, issued_on, check_status, reviewed_by, reviewed_at,
        detected_component, patient_uhid, verifier_role
    )
    VALUES (
        coalesce(nullif(btrim(p_image_path), ''), 'cohort.png'),
        coalesce(nullif(btrim(p_image_hash), ''),
                 'cohort-' || p_cohort_id || '-' || encode(gen_random_bytes(6), 'hex')),
        dhaka_today(),
        'verified',
        p_actor_id,
        now(),
        v_cohort.component,
        v_cohort.patient_uhid,
        CASE WHEN v_is_admin THEN 'ops_duty' ELSE 'hospital_staff' END
    )
    RETURNING slip_id INTO v_slip_id;

    INSERT INTO blood_request (
        slip_id, hospital_id, requester_id, blood_group, bags_needed,
        urgency, needed_by, status, component, request_mode, patient_uhid
    )
    VALUES (
        v_slip_id,
        v_cohort.hospital_id,
        v_requester,
        v_cohort.blood_group,
        1,
        'scheduled',
        greatest(now() + interval '4 hours', (v_cohort.next_due_date::timestamp AT TIME ZONE 'Asia/Dhaka')),
        'searching',
        v_cohort.component,
        'voluntary',
        v_cohort.patient_uhid
    )
    RETURNING request_id INTO p_request_id;

    SELECT cd.donor_id,
           round((ST_Distance(
               donor_effective_location(d.home_location, d.current_location, d.current_location_at),
               h.location
           ) / 1000)::numeric, 2)
      INTO p_donor_id, v_dist_km
      FROM thalassemia_cohort_donor cd
      JOIN donor d ON d.user_id = cd.donor_id
      JOIN hospital h ON h.hospital_id = v_cohort.hospital_id
      JOIN health_verdict hv ON hv.donor_id = d.user_id
     WHERE cd.cohort_id = p_cohort_id
       AND d.blood_group = v_cohort.blood_group
       AND d.is_available
       AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= dhaka_today())
       AND hv.verdict = 'can_donate'
       AND (hv.valid_until IS NULL OR hv.valid_until >= dhaka_today())
       AND d.user_id <> v_requester
       AND NOT EXISTS (
           SELECT 1 FROM mission am
            WHERE am.donor_id = d.user_id
              AND am.status NOT IN ('completed', 'cancelled', 'failed_screening')
       )
     ORDER BY cd.slot_order ASC
     LIMIT 1;

    IF p_donor_id IS NOT NULL THEN
        INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km)
        VALUES (p_request_id, p_donor_id, 0, coalesce(v_dist_km, 0.5));
    END IF;

    UPDATE thalassemia_cohort
       SET last_transfusion = v_cohort.next_due_date,
           next_due_date    = v_cohort.next_due_date + interval_days
     WHERE cohort_id = p_cohort_id;

    PERFORM pg_notify('live_board', p_request_id::text);
END $$;

CREATE OR REPLACE FUNCTION seed_united_medical_pilot() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_umch_id   int;
    v_staff_id  int;
    v_comm_id   int;
    v_pw        text;
    v_rider1_id int;
    v_rider2_id int;
    v_cohort_id int;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM hospital WHERE hospital_id = 1)
       OR EXISTS (SELECT 1 FROM hospital WHERE name = 'United Medical College Hospital') THEN
        RETURN NULL;
    END IF;

    v_pw := crypt('sprint2-login', gen_salt('bf'));

    INSERT INTO hospital (name, address, location)
    VALUES ('United Medical College Hospital',
            'United City, Madani Avenue, Satarkul, Dhaka',
            ST_MakePoint(90.4470, 23.7979)::geography)
    RETURNING hospital_id INTO v_umch_id;

    INSERT INTO app_user (full_name, phone, password_hash, account_type)
    VALUES ('UMCH Blood Bank', '01500000004', crypt('bloodride123', gen_salt('bf')), 'staff')
    RETURNING user_id INTO v_staff_id;

    INSERT INTO hospital_staff (user_id, hospital_id)
    VALUES (v_staff_id, v_umch_id);

    INSERT INTO community (name, kind, location, join_policy, email_domain)
    VALUES ('United City (UMC & UIU)', 'institution',
            ST_MakePoint(90.4485, 23.7982)::geography, 'invite', 'umc.edu.bd')
    RETURNING community_id INTO v_comm_id;

    INSERT INTO community_invite (code, community_id, kind, uses_left, expires_at)
    VALUES
      ('JOIN-' || upper(encode(gen_random_bytes(3), 'hex')), v_comm_id, 'member', NULL, NULL),
      ('FAMILY-' || upper(encode(gen_random_bytes(3), 'hex')), v_comm_id, 'family', NULL, now() + interval '1 year');

    WITH g AS (
        SELECT i,
               CASE (i % 10)
                   WHEN 0 THEN 'O+'
                   WHEN 1 THEN 'O+'
                   WHEN 2 THEN 'O+'
                   WHEN 3 THEN 'B+'
                   WHEN 4 THEN 'B+'
                   WHEN 5 THEN 'A+'
                   WHEN 6 THEN 'A+'
                   WHEN 7 THEN 'O-'
                   WHEN 8 THEN 'AB-'
                   ELSE 'O+'
               END AS bg,
               '0138' || lpad(i::text, 7, '0') AS phone,
               ST_Project(ST_MakePoint(90.4470, 23.7979)::geography, 400 + i * 75, radians(i * 9))::geography AS loc
          FROM generate_series(1, 40) AS i
    ), u AS (
        INSERT INTO app_user (community_id, full_name, phone, password_hash, account_type)
        SELECT v_comm_id, 'United City Donor ' || i, phone, v_pw, 'member'
          FROM g ORDER BY i
        RETURNING user_id, phone
    ), d AS (
        INSERT INTO donor (user_id, blood_group, home_location, is_available)
        SELECT u.user_id, g.bg, g.loc, true
          FROM u JOIN g USING (phone)
        RETURNING user_id
    ), cm AS (
        INSERT INTO community_member (community_id, user_id, proven_by)
        SELECT v_comm_id, u.user_id, 'invite_code' FROM u
        ON CONFLICT DO NOTHING
    )
    INSERT INTO health_verdict (donor_id, verdict, valid_until)
    SELECT user_id, 'can_donate', dhaka_today() + 90 FROM d;

    INSERT INTO app_user (community_id, full_name, phone, password_hash, account_type)
    VALUES (v_comm_id, 'Rider United City 1', '01900000004', v_pw, 'member')
    ON CONFLICT (phone) DO UPDATE
       SET community_id = v_comm_id, full_name = EXCLUDED.full_name
    RETURNING user_id INTO v_rider1_id;

    INSERT INTO app_user (community_id, full_name, phone, password_hash, account_type)
    VALUES (v_comm_id, 'Rider United City 2', '01900000005', v_pw, 'member')
    ON CONFLICT (phone) DO UPDATE
       SET community_id = v_comm_id, full_name = EXCLUDED.full_name
    RETURNING user_id INTO v_rider2_id;

    INSERT INTO rider (user_id, rider_type, licence_no, plate_no, on_duty)
    VALUES
      (v_rider1_id, 'volunteer', 'DL-0004', 'DHAKA-METRO-HA-0004', true),
      (v_rider2_id, 'volunteer', 'DL-0005', 'DHAKA-METRO-HA-0005', true)
    ON CONFLICT (user_id) DO UPDATE SET on_duty = true;

    INSERT INTO charity_fund (community_id, name, balance_bdt)
    VALUES (v_comm_id, 'United City Health Charity Fund', 5000)
    ON CONFLICT (name) DO NOTHING;

    UPDATE known_doctor kd
       SET hospital_id = h.hospital_id
      FROM hospital h
     WHERE kd.hospital_id IS NULL
       AND (
           (kd.bmdc_reg_no IN ('A-12345', 'A-44219') AND h.name = 'Dhaka Medical College Hospital')
           OR (kd.bmdc_reg_no = 'A-51802' AND h.name = 'Bangladesh Medical University Hospital')
           OR (kd.bmdc_reg_no = 'A-60314' AND h.name = 'Square Hospital')
       );

    INSERT INTO known_doctor (bmdc_reg_no, full_name, hospital_id, department, verified, emp_id)
    VALUES
      ('UMCH-6158', 'Dr. Shuchi', v_umch_id, 'Paediatrics', true, '6158'),
      ('A-71204', 'Dr. Mohammad Abdur Rahman', v_umch_id, 'Paediatrics', true, '6101')
    ON CONFLICT (bmdc_reg_no) DO UPDATE
       SET hospital_id = EXCLUDED.hospital_id,
           emp_id      = EXCLUDED.emp_id,
           verified    = true;

    INSERT INTO blood_bank_stock (hospital_id, component, blood_group, units_available, updated_by)
    SELECT h.hospital_id, c.comp, g.bg,
           CASE WHEN c.comp = 'whole_blood' AND g.bg IN ('O+','B+','A+') THEN 6
                WHEN c.comp = 'rcc' AND g.bg IN ('O+','B+') THEN 4
                WHEN c.comp = 'plt_apheresis' AND g.bg = 'O+' THEN 2
                ELSE 1 END,
           v_staff_id
      FROM hospital h
      CROSS JOIN (VALUES ('whole_blood'), ('rcc'), ('plt_apheresis'), ('ffp')) AS c(comp)
      CROSS JOIN (VALUES ('O+'), ('B+'), ('A+'), ('AB+'), ('O-'), ('AB-')) AS g(bg)
    ON CONFLICT (hospital_id, component, blood_group) DO NOTHING;

    INSERT INTO thalassemia_cohort (
        patient_name, patient_phone, patient_uhid, hospital_id,
        blood_group, component, interval_days, next_due_date, created_by
    )
    VALUES (
        'Ayaan Rahman', '01600000099', '1000029174', v_umch_id,
        'O+', 'rcc', 21, dhaka_today() + 5, v_staff_id
    )
    RETURNING cohort_id INTO v_cohort_id;

    INSERT INTO thalassemia_cohort_donor (cohort_id, donor_id, slot_order)
    SELECT v_cohort_id, d.user_id, row_number() OVER (ORDER BY d.user_id)
      FROM donor d
      JOIN app_user u ON u.user_id = d.user_id
     WHERE u.community_id = v_comm_id
       AND d.blood_group = 'O+'
     LIMIT 4;

    RETURN NULL;
END $$;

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
           AND (hv.valid_until IS NULL OR hv.valid_until >= dhaka_today())
           AND d.is_available
           AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= dhaka_today())
           AND ST_DWithin(donor_effective_location(d.home_location, d.current_location, d.current_location_at),
                          h.location, d.max_km * 1000)
           AND donor_will_take_alert(d.user_id, r.urgency)
           AND d.user_id <> r.requester_id
           AND NOT EXISTS (SELECT 1 FROM app_user u
                            WHERE u.user_id = d.user_id AND u.is_blocked)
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

CREATE OR REPLACE PROCEDURE set_health_verdict(
    p_donor_id int, p_yes_keys text[], INOUT p_verdict text DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_permanent boolean;
    v_days      int;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM donor WHERE user_id = p_donor_id) THEN
        RAISE EXCEPTION 'donor_not_found: %', p_donor_id USING ERRCODE = 'BR016';
    END IF;

    IF EXISTS (SELECT 1 FROM health_verdict WHERE donor_id = p_donor_id AND verdict = 'cannot') THEN
        p_verdict := 'cannot';
        RETURN;
    END IF;

    SELECT bool_or(q.block_days IS NULL), coalesce(max(q.block_days), 0)
      INTO v_permanent, v_days
      FROM health_question q
     WHERE q.active AND q.q_key = ANY (coalesce(p_yes_keys, '{}'));

    IF v_permanent THEN
        p_verdict := 'cannot';
        INSERT INTO health_verdict (donor_id, verdict, wait_until, valid_until, decided_at)
        VALUES (p_donor_id, 'cannot', NULL, NULL, now())
        ON CONFLICT (donor_id) DO UPDATE
           SET verdict = 'cannot', wait_until = NULL, valid_until = NULL, decided_at = now();
    ELSIF v_days > 0 THEN
        p_verdict := 'wait';
        INSERT INTO health_verdict (donor_id, verdict, wait_until, valid_until, decided_at)
        VALUES (p_donor_id, 'wait', dhaka_today() + v_days, NULL, now())
        ON CONFLICT (donor_id) DO UPDATE
           SET verdict = 'wait', wait_until = dhaka_today() + v_days, valid_until = NULL, decided_at = now();
    ELSE
        p_verdict := 'can_donate';
        INSERT INTO health_verdict (donor_id, verdict, wait_until, valid_until, decided_at)
        VALUES (p_donor_id, 'can_donate', NULL, dhaka_today() + 90, now())
        ON CONFLICT (donor_id) DO UPDATE
           SET verdict = 'can_donate', wait_until = NULL, valid_until = dhaka_today() + 90, decided_at = now();
    END IF;
END $$;

INSERT INTO schema_version (version)
VALUES ('0020_sim_bug_fixes')
ON CONFLICT DO NOTHING;
