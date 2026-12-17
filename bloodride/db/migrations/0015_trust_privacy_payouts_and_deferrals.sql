-- Trust, Privacy, Payouts, and Deferrals:
--   1. Cryptographic 4-digit PINs (gen_random_bytes) & 5-attempt code lockout (BR039)
--   2. Rider pickup (300 m) & drop-off (350 m) GPS geofencing (BR046)
--   3. Immutable append-only split-leg rider payouts (trg_payout_immutable, BR040)
--   4. Ops ride voucher approval (capped at round-trip quote_fare)
--   5. Circle proof enforcement in register_donor + cryptographic invite generator
--   6. First-name masking in v_request_messages + phone-number blocking in send_message (BR045)
--   7. Permanent deferral lock, female 120-day cooldown, backup promotion on screening failure,
--      temporary deferral procedure, and Dhaka empirical health questions
--   8. Hospital-scoped expire_stale_requests, GPS-aware rider_candidates, extended v_ops_attention,
--      and verifier_role tracking in review_slip

ALTER TABLE mission
  ADD COLUMN IF NOT EXISTS code_attempts       int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS code_locked_at      timestamptz,
  ADD COLUMN IF NOT EXISTS voucher_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS voucher_max_bdt     int;

-- ---------------------------------------------------------------
-- 1. Cryptographic 4-digit PIN & brute-force lockout
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION crypto_pin4() RETURNS char(4)
LANGUAGE sql VOLATILE AS $$
    SELECT lpad(((get_byte(b, 0) * 256 + get_byte(b, 1)) % 10000)::text, 4, '0')::char(4)
      FROM (SELECT gen_random_bytes(2) AS b) x
$$;

CREATE OR REPLACE PROCEDURE record_failed_code_attempt(
    p_mission_id int,
    INOUT p_attempts int DEFAULT NULL,
    INOUT p_locked boolean DEFAULT NULL)
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE mission
       SET code_attempts  = code_attempts + 1,
           code_locked_at = CASE WHEN code_attempts + 1 >= 5
                                 THEN coalesce(code_locked_at, now())
                                 ELSE code_locked_at END
     WHERE mission_id = p_mission_id
    RETURNING code_attempts, (code_locked_at IS NOT NULL) INTO p_attempts, p_locked;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF p_locked THEN
        PERFORM pg_notify('live_board', request_id::text) FROM mission WHERE mission_id = p_mission_id;
    END IF;
END $$;

-- ---------------------------------------------------------------
-- 2. Immutable split-leg rider payouts
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION payout_entry_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'payout_immutable: payout_entry rows cannot be modified or deleted'
          USING ERRCODE = 'BR040';
END $$;

DROP TRIGGER IF EXISTS trg_payout_immutable ON payout_entry;
CREATE TRIGGER trg_payout_immutable
    BEFORE UPDATE OR DELETE ON payout_entry
    FOR EACH ROW EXECUTE FUNCTION payout_entry_append_only();

CREATE UNIQUE INDEX IF NOT EXISTS payout_mission_leg_fare_uidx
    ON payout_entry (mission_id, leg_no)
    WHERE kind = 'fare';

-- ---------------------------------------------------------------
-- 3. accept_mission & set_mission_ride_preference using crypto_pin4()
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
           arrival_code = p_arrival_code
     WHERE mission_id = p_mission_id;
END $$;

CREATE OR REPLACE PROCEDURE set_mission_ride_preference(
    p_mission_id int,
    p_donor_id int,
    p_needs_ride boolean,
    INOUT p_arrival_code char(4) DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status   text;
    v_rider_id int;
    v_code     char(4);
BEGIN
    SELECT status, rider_id, arrival_code INTO v_status, v_rider_id, v_code
      FROM mission
     WHERE mission_id = p_mission_id AND donor_id = p_donor_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF v_rider_id IS NOT NULL OR v_status <> 'reserved' THEN
        RAISE EXCEPTION 'wrong_stage: ride preference can only change before a rider is assigned'
              USING ERRCODE = 'BR031';
    END IF;

    IF NOT p_needs_ride AND v_code IS NULL THEN
        v_code := crypto_pin4();
    END IF;

    UPDATE mission
       SET ride_requested = p_needs_ride,
           travel_mode    = CASE WHEN p_needs_ride THEN 'escorted' ELSE 'self' END,
           arrival_code   = v_code
     WHERE mission_id = p_mission_id;

    p_arrival_code := v_code;
END $$;

-- ---------------------------------------------------------------
-- 4. confirm_pickup, arrival_at_counter, confirm_dropoff (lockout, geofence, payouts)
-- ---------------------------------------------------------------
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
    IF v_rider_loc IS NOT NULL AND v_rider_at > now() - interval '5 minutes' THEN
        IF NOT ST_DWithin(v_rider_loc, v_target_loc, 300) THEN
            RAISE EXCEPTION 'rider_too_far: move within 300 m of pickup point to confirm pickup'
                  USING ERRCODE = 'BR046';
        END IF;
    END IF;

    UPDATE mission SET pickup_at = now() WHERE mission_id = p_mission_id
    RETURNING pickup_at INTO p_pickup_at;
END $$;

CREATE OR REPLACE PROCEDURE arrival_at_counter(
    p_mission_id int, p_staff_id int, p_code text,
    INOUT p_status text DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status       text;
    v_travel_mode  text;
    v_hospital     int;
    v_rider_id     int;
    v_attempts     int;
    v_locked_at    timestamptz;
    v_arrival_code char(4);
BEGIN
    SELECT m.status, m.travel_mode, r.hospital_id, m.rider_id,
           m.code_attempts, m.code_locked_at, m.arrival_code
      INTO v_status, v_travel_mode, v_hospital, v_rider_id,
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
    IF v_arrival_code IS DISTINCT FROM btrim(p_code) THEN
        RAISE EXCEPTION 'code_mismatch: that is not the arrival code on the donor''s phone'
              USING ERRCODE = 'BR032';
    END IF;

    UPDATE mission SET status = 'at_hospital' WHERE mission_id = p_mission_id
    RETURNING status INTO p_status;

    IF v_rider_id IS NOT NULL THEN
        INSERT INTO payout_entry (mission_id, leg_no, kind, amount_bdt)
        SELECT t.mission_id, 1, 'fare', t.quoted_fare_bdt
          FROM trip t
         WHERE t.mission_id = p_mission_id AND t.leg_no = 1
        ON CONFLICT DO NOTHING;
    END IF;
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
           donor_effective_location(d.home_location, d.current_location, d.current_location_at),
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
    IF v_rider_loc IS NOT NULL AND v_rider_at > now() - interval '5 minutes' THEN
        IF NOT ST_DWithin(v_rider_loc, v_target_loc, 350) THEN
            RAISE EXCEPTION 'rider_too_far: move within 350 m of drop-off point to confirm drop-off'
                  USING ERRCODE = 'BR046';
        END IF;
    END IF;

    UPDATE mission SET status = 'completed' WHERE mission_id = p_mission_id
    RETURNING status INTO p_status;

    INSERT INTO payout_entry (mission_id, leg_no, kind, amount_bdt)
    SELECT t.mission_id, 2, 'fare', t.quoted_fare_bdt
      FROM trip t
     WHERE t.mission_id = p_mission_id AND t.leg_no = 2
    ON CONFLICT DO NOTHING;
END $$;

-- ---------------------------------------------------------------
-- 5. Ops ride voucher approval (capped at round-trip quote_fare)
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
BEGIN
    IF NOT EXISTS (SELECT 1 FROM app_user WHERE user_id = p_actor_id AND account_type = 'admin') THEN
        RAISE EXCEPTION 'not_ops: user % may not approve ride vouchers', p_actor_id USING ERRCODE = 'BR035';
    END IF;

    SELECT m.request_id,
           ST_Distance(
               donor_effective_location(d.home_location, d.current_location, d.current_location_at),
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
    IF p_max_bdt IS NOT NULL THEN
        IF p_max_bdt <= 0 THEN
            RAISE EXCEPTION 'bad_amount: voucher cap must be positive' USING ERRCODE = 'BR043';
        END IF;
        p_max_bdt := least(p_max_bdt, v_round_trip);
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
-- 6. Circle proof & cryptographic invites (Bugs 17 & 29)
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE register_donor(
    p_full_name text, p_phone text, p_password text, p_blood_group text,
    p_lat double precision, p_lng double precision, p_community_id int,
    p_invite_code text DEFAULT NULL, INOUT p_user_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_type        text;
    v_inviter     int;
    v_circle      int := p_community_id;
    v_join_policy text;
    v_exists      boolean;
BEGIN
    SELECT user_id, account_type INTO p_user_id, v_type FROM app_user WHERE phone = p_phone FOR UPDATE;
    v_exists := FOUND;
    IF FOUND AND v_type <> 'guest' THEN
        RAISE EXCEPTION 'phone_taken: % already has an account', p_phone USING ERRCODE = 'BR014';
    END IF;

    IF p_invite_code IS NOT NULL THEN
        SELECT ci.community_id, ci.created_by INTO v_circle, v_inviter
          FROM community_invite ci
         WHERE ci.code = upper(btrim(p_invite_code))
           AND ci.kind = 'member'
           AND (ci.expires_at IS NULL OR ci.expires_at > now())
           AND (ci.uses_left IS NULL OR ci.uses_left > 0)
           FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'invite_bad: % is not a usable invite code', p_invite_code USING ERRCODE = 'BR018';
        END IF;
        UPDATE community_invite SET uses_left = uses_left - 1 WHERE code = upper(btrim(p_invite_code));
    ELSIF v_circle IS NOT NULL THEN
        SELECT join_policy INTO v_join_policy FROM community WHERE community_id = v_circle;
        IF NOT FOUND OR v_join_policy <> 'open' THEN
            v_circle := NULL;
        END IF;
    END IF;

    IF v_exists THEN
        UPDATE app_user
           SET full_name = p_full_name, community_id = v_circle, account_type = 'member',
               password_hash = crypt(p_password, gen_salt('bf'))
         WHERE user_id = p_user_id;
    ELSE
        INSERT INTO app_user (full_name, phone, community_id, password_hash, account_type)
        VALUES (p_full_name, p_phone, v_circle, crypt(p_password, gen_salt('bf')), 'member')
        RETURNING user_id INTO p_user_id;
    END IF;

    INSERT INTO donor (user_id, blood_group, home_location)
    VALUES (p_user_id, p_blood_group,
            ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography);

    IF v_circle IS NOT NULL THEN
        INSERT INTO community_member (community_id, user_id, proven_by)
        VALUES (v_circle, p_user_id, CASE WHEN p_invite_code IS NULL THEN 'leader' ELSE 'invite_code' END)
        ON CONFLICT DO NOTHING;
    END IF;
    IF v_inviter IS NOT NULL AND v_inviter <> p_user_id THEN
        INSERT INTO referral (invitee_id, inviter_id, community_id)
        VALUES (p_user_id, v_inviter, v_circle) ON CONFLICT DO NOTHING;
    END IF;
END $$;

CREATE OR REPLACE PROCEDURE create_community_invite(
    p_user_id int,
    p_community_id int,
    p_kind text,
    p_uses int DEFAULT 10,
    p_days int DEFAULT 30,
    INOUT p_code text DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_allowed boolean := false;
BEGIN
    IF p_kind NOT IN ('member', 'family') THEN
        RAISE EXCEPTION 'bad_invite_kind: % (member, family)', p_kind USING ERRCODE = 'BR031';
    END IF;
    IF p_uses IS NOT NULL AND p_uses <= 0 THEN
        RAISE EXCEPTION 'bad_uses: uses must be positive (%)' , p_uses USING ERRCODE = 'BR043';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM community WHERE community_id = p_community_id) THEN
        RAISE EXCEPTION 'circle_not_found: %', p_community_id USING ERRCODE = 'BR003';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM app_user u
         WHERE u.user_id = p_user_id
           AND (
               u.account_type = 'admin'
               OR (u.account_type = 'leader' AND u.community_id = p_community_id)
           )
    ) OR (
        p_kind = 'family' AND EXISTS (
            SELECT 1 FROM community_member cm
             WHERE cm.community_id = p_community_id AND cm.user_id = p_user_id
        )
    ) INTO v_allowed;
    IF NOT v_allowed THEN
        RAISE EXCEPTION 'not_allowed: user % cannot create % invite for circle %',
              p_user_id, p_kind, p_community_id USING ERRCODE = 'BR008';
    END IF;

    p_code := 'BR-' || upper(encode(gen_random_bytes(4), 'hex'));
    INSERT INTO community_invite (code, community_id, created_by, kind, uses_left, expires_at)
    VALUES (
        p_code,
        p_community_id,
        p_user_id,
        p_kind,
        p_uses,
        CASE WHEN p_days IS NULL THEN NULL ELSE now() + make_interval(days => p_days) END
    );
END $$;

-- ---------------------------------------------------------------
-- 7. First-name masking & phone number filter in chat (Bugs 18 & 31)
-- ---------------------------------------------------------------
CREATE OR REPLACE VIEW v_request_messages AS
SELECT m.message_id, m.request_id, m.from_user_id,
       CASE WHEN m.from_user_id = r.requester_id THEN 'family' ELSE 'donor' END AS from_role,
       split_part(btrim(u.full_name), ' ', 1) AS full_name,
       m.body, m.created_at, m.seen_at
  FROM message m
  JOIN blood_request r USING (request_id)
  JOIN app_user u ON u.user_id = m.from_user_id;

CREATE OR REPLACE PROCEDURE send_message(
    p_request_id int, p_from_user int, p_body text, INOUT p_message_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status text;
    v_ok     boolean;
    v_digits text;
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

    v_digits := regexp_replace(coalesce(p_body, ''), '[\s.\-()+]+', '', 'g');
    IF v_digits ~ '01[3-9][0-9]{8}' OR v_digits ~ '[0-9]{8,}' THEN
        RAISE EXCEPTION 'phone_in_message: phone numbers are not allowed in masked chat'
              USING ERRCODE = 'BR045';
    END IF;

    INSERT INTO message (request_id, from_user_id, body)
    VALUES (p_request_id, p_from_user, btrim(p_body))
    RETURNING message_id INTO p_message_id;
END $$;

-- ---------------------------------------------------------------
-- 8. Deferral lock, female 120-day cooldown, backup promotion & Dhaka health questions (Bug 20)
-- ---------------------------------------------------------------
ALTER TABLE donor
  ADD COLUMN IF NOT EXISTS sex text NOT NULL DEFAULT 'male' CHECK (sex IN ('male', 'female')),
  ADD COLUMN IF NOT EXISTS pickup_landmark text;

CREATE OR REPLACE FUNCTION set_next_eligible() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE donor d
       SET next_eligible_date = latest.last_donated + CASE WHEN d.sex = 'female' THEN 120 ELSE 90 END
      FROM (SELECT dn.donor_id, max(dn.donated_on) AS last_donated
              FROM donation dn
             WHERE dn.donor_id IN (SELECT DISTINCT donor_id FROM new_rows)
             GROUP BY dn.donor_id) AS latest
     WHERE d.user_id = latest.donor_id;
    RETURN NULL;
END $$;

CREATE OR REPLACE PROCEDURE set_health_verdict(p_donor_id int, p_yes_keys text[],
                                               INOUT p_verdict text DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_permanent boolean;
    v_days      int;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM donor WHERE user_id = p_donor_id) THEN
        RAISE EXCEPTION 'donor_not_found: %', p_donor_id USING ERRCODE = 'BR016';
    END IF;

    -- Permanent 'cannot' verdict is sticky and cannot be lifted by re-answering.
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
        VALUES (p_donor_id, 'wait', current_date + v_days, NULL, now())
        ON CONFLICT (donor_id) DO UPDATE
           SET verdict = 'wait', wait_until = current_date + v_days, valid_until = NULL, decided_at = now();
    ELSE
        p_verdict := 'can_donate';
        INSERT INTO health_verdict (donor_id, verdict, wait_until, valid_until, decided_at)
        VALUES (p_donor_id, 'can_donate', NULL, current_date + 90, now())
        ON CONFLICT (donor_id) DO UPDATE
           SET verdict = 'can_donate', wait_until = NULL, valid_until = current_date + 90, decided_at = now();
    END IF;
END $$;

CREATE OR REPLACE PROCEDURE record_outcome(
    p_mission_id int, p_staff_id int, p_outcome text,
    INOUT p_status text DEFAULT NULL, INOUT p_donation_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status     text;
    v_donor      int;
    v_hospital   int;
    v_req_id     int;
    v_req_status text;
    v_bags       int;
    v_backup_id  int;
    v_active     int;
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

    SELECT m.status, m.donor_id, r.hospital_id INTO v_status, v_donor, v_hospital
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
        VALUES (v_donor, p_mission_id, current_date, 'bloodride')
        ON CONFLICT (mission_id) DO NOTHING
        RETURNING donation_id INTO p_donation_id;
        IF p_donation_id IS NULL THEN
            SELECT donation_id INTO p_donation_id FROM donation WHERE mission_id = p_mission_id;
        END IF;
        UPDATE mission SET status = 'resting', donated_at = now() WHERE mission_id = p_mission_id
        RETURNING status INTO p_status;
    ELSE
        IF p_outcome = 'not_today' THEN
            UPDATE mission SET status = 'cancelled' WHERE mission_id = p_mission_id RETURNING status INTO p_status;
        ELSE
            UPDATE mission SET status = 'failed_screening' WHERE mission_id = p_mission_id RETURNING status INTO p_status;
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
           AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= current_date)
           AND EXISTS (SELECT 1 FROM health_verdict hv
                        WHERE hv.donor_id = d.user_id
                          AND hv.verdict = 'can_donate'
                          AND (hv.valid_until IS NULL OR hv.valid_until >= current_date))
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
    VALUES (v_donor, 'wait', current_date + p_wait_days, NULL, now())
    ON CONFLICT (donor_id) DO UPDATE
       SET verdict = 'wait', wait_until = current_date + p_wait_days, valid_until = NULL, decided_at = now();
END $$;

INSERT INTO health_question (q_key, question, block_days, active, sort) VALUES
  ('underweight_50kg',       'Do you currently weigh under 50 kg?', 60, true, 6),
  ('recent_antibiotics_14d', 'Have you taken antibiotics or had dengue/typhoid in the last 14 days?', 14, true, 7),
  ('low_hb_anemia_history',  'Were you recently deferred for low haemoglobin or anaemia?', 30, true, 8)
ON CONFLICT (q_key) DO NOTHING;

-- ---------------------------------------------------------------
-- 9. Hospital-scoped expire_stale_requests, GPS-aware rider_candidates,
--    extended v_ops_attention, and verifier_role in review_slip
-- ---------------------------------------------------------------
DROP FUNCTION IF EXISTS expire_stale_requests(int);
CREATE OR REPLACE FUNCTION expire_stale_requests(
    p_grace_hours int DEFAULT 2,
    p_hospital_id int DEFAULT NULL)
RETURNS TABLE(request_id int)
LANGUAGE plpgsql AS $$
BEGIN
    RETURN QUERY
    WITH expired AS (
        UPDATE blood_request r
           SET status = 'expired'
         WHERE r.status IN ('open', 'searching')
           AND (p_hospital_id IS NULL OR r.hospital_id = p_hospital_id)
           AND r.needed_by < now() - make_interval(hours => p_grace_hours)
           AND NOT EXISTS (
               SELECT 1 FROM mission m
                WHERE m.request_id = r.request_id
                  AND m.status NOT IN ('cancelled', 'failed_screening')
           )
        RETURNING r.request_id
    )
    SELECT e.request_id FROM expired e;
END $$;

CREATE OR REPLACE FUNCTION rider_candidates(p_mission_id int, p_max_km numeric DEFAULT 8)
RETURNS TABLE (rider_id int, full_name text, distance_km numeric, plate_no text)
LANGUAGE sql STABLE AS $$
    SELECT r.user_id, u.full_name,
           round((ST_Distance(
               coalesce(
                   CASE WHEN r.last_location IS NOT NULL AND r.location_at > now() - interval '15 minutes'
                        THEN r.last_location END,
                   c.location
               ),
               donor_effective_location(don.home_location, don.current_location, don.current_location_at)
           ) / 1000)::numeric, 2),
           r.plate_no
      FROM mission m
      JOIN donor don ON don.user_id = m.donor_id
      JOIN rider r ON r.on_duty
      JOIN app_user u ON u.user_id = r.user_id
      LEFT JOIN community c ON c.community_id = u.community_id
     WHERE m.mission_id = p_mission_id
       AND m.rider_id IS NULL
       AND m.status IN ('reserved', 'en_route')
       AND coalesce(
               CASE WHEN r.last_location IS NOT NULL AND r.location_at > now() - interval '15 minutes'
                    THEN r.last_location END,
               c.location
           ) IS NOT NULL
       AND ST_DWithin(
               coalesce(
                   CASE WHEN r.last_location IS NOT NULL AND r.location_at > now() - interval '15 minutes'
                        THEN r.last_location END,
                   c.location
               ),
               donor_effective_location(don.home_location, don.current_location, don.current_location_at),
               p_max_km * 1000
           )
       AND NOT EXISTS (SELECT 1 FROM mission a
                        WHERE a.rider_id = r.user_id
                          AND a.status NOT IN ('completed', 'cancelled', 'failed_screening'))
     ORDER BY ST_Distance(
         coalesce(
             CASE WHEN r.last_location IS NOT NULL AND r.location_at > now() - interval '15 minutes'
                  THEN r.last_location END,
             c.location
         ),
         donor_effective_location(don.home_location, don.current_location, don.current_location_at)
     )
$$;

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
                                                     WHEN 'urgent'    THEN 15
                                                     ELSE 60 END)
UNION ALL
SELECT 'no_rider', m.mission_id,
       'Mission ' || m.mission_id || ' has had no rider for over 5 minutes',
       m.created_at, r.hospital_id
  FROM mission m JOIN blood_request r USING (request_id)
 WHERE m.rider_id IS NULL AND m.car_booked_at IS NULL
   AND m.status IN ('reserved', 'en_route') AND m.created_at < now() - interval '5 minutes'
UNION ALL
SELECT 'stalled_trip', m.mission_id,
       'Mission ' || m.mission_id || ' has not moved in 20 minutes',
       greatest(m.created_at, coalesce((SELECT max(e.changed_at) FROM mission_event e
                                         WHERE e.mission_id = m.mission_id), m.created_at)),
       r.hospital_id
  FROM mission m JOIN blood_request r USING (request_id)
 WHERE m.status IN ('en_route', 'at_hospital', 'resting', 'returning')
   AND greatest(m.created_at, coalesce((SELECT max(e.changed_at) FROM mission_event e
                                         WHERE e.mission_id = m.mission_id), m.created_at))
       < now() - interval '20 minutes'
UNION ALL
SELECT 'unwell_donor', ci.check_in_id,
       'A donor said they felt unwell after donating (mission ' || dn.mission_id || ')',
       ci.created_at, r.hospital_id
  FROM check_in ci
  JOIN donation dn USING (donation_id)
  JOIN mission m ON m.mission_id = dn.mission_id
  JOIN blood_request r USING (request_id)
 WHERE ci.feeling = 'unwell'
UNION ALL
SELECT 'call_waiting', rc.relay_id,
       'Somebody pressed call me on request ' || rc.request_id || ' (the number is on the calls list)',
       rc.created_at, r.hospital_id
  FROM relay_call rc JOIN blood_request r USING (request_id)
 WHERE rc.done_at IS NULL
UNION ALL
SELECT 'blocked_number', u.user_id,
       'Number ' || u.phone || ' is blocked after reports',
       u.created_at, NULL::int
  FROM app_user u
 WHERE u.is_blocked
UNION ALL
SELECT 'code_locked', m.mission_id,
       'Mission ' || m.mission_id || ' locked after ' || m.code_attempts || ' failed code attempts',
       m.code_locked_at, r.hospital_id
  FROM mission m JOIN blood_request r USING (request_id)
 WHERE m.code_locked_at IS NOT NULL
   AND m.status NOT IN ('completed', 'cancelled', 'failed_screening')
UNION ALL
SELECT 'collusion_pair', max(m.mission_id),
       'Rider ' || m.rider_id || ' and donor ' || m.donor_id || ' paired ' || count(*) || ' times in 30 days',
       max(m.created_at), max(r.hospital_id)
  FROM mission m JOIN blood_request r USING (request_id)
 WHERE m.rider_id IS NOT NULL
   AND m.created_at > now() - interval '30 days'
 GROUP BY m.rider_id, m.donor_id
HAVING count(*) >= 2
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
   AND (r.search_round >= 2 OR r.created_at < now() - interval '15 minutes');

CREATE OR REPLACE PROCEDURE review_slip(p_slip_id int, p_user_id int, p_approve boolean)
LANGUAGE plpgsql AS $$
DECLARE
    v_hospital int;
    v_check    text;
    v_is_admin boolean := false;
BEGIN
    SELECT r.hospital_id, s.check_status INTO v_hospital, v_check
      FROM requisition_slip s JOIN blood_request r USING (slip_id)
     WHERE s.slip_id = p_slip_id
       FOR UPDATE OF s;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'request_not_found: slip %', p_slip_id USING ERRCODE = 'BR003';
    END IF;
    SELECT (account_type = 'admin') INTO v_is_admin FROM app_user WHERE user_id = p_user_id;
    v_is_admin := coalesce(v_is_admin, false);
    IF NOT v_is_admin
       AND NOT EXISTS (SELECT 1 FROM hospital_staff WHERE user_id = p_user_id AND hospital_id = v_hospital) THEN
        RAISE EXCEPTION 'not_allowed: user % cannot review requests of hospital %', p_user_id, v_hospital
              USING ERRCODE = 'BR008';
    END IF;
    IF v_check NOT IN ('needs_review', 'auto_verified') THEN
        RAISE EXCEPTION 'already_reviewed: slip % is already %', p_slip_id, v_check USING ERRCODE = 'BR012';
    END IF;

    UPDATE requisition_slip
       SET check_status  = CASE WHEN p_approve THEN 'verified' ELSE 'rejected' END,
           reviewed_by   = p_user_id,
           reviewed_at   = now(),
           verifier_role = CASE WHEN v_is_admin THEN 'ops_duty' ELSE 'hospital_staff' END
     WHERE slip_id = p_slip_id;
    IF NOT p_approve THEN
        UPDATE blood_request SET status = 'cancelled' WHERE slip_id = p_slip_id;
    END IF;
    PERFORM pg_notify('live_board', request_id::text) FROM blood_request WHERE slip_id = p_slip_id;
END $$;

INSERT INTO schema_version (version) VALUES ('0015_trust_privacy_payouts_and_deferrals') ON CONFLICT DO NOTHING;
