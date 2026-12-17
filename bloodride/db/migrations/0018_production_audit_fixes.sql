-- Wave 11A: the production audit fixes that belong in the database.
--
--   1. Mission PIN unlock and a separate 5-attempt budget per stage (10B P0-2)
--   2. ops_ack plus a cleaner v_ops_attention: self-travel is not "no rider", a normal rest is not
--      "stalled", fare help is a real row, and unwell/collusion/tele-recruit can be closed
--      (10B P1-2, P1-4, P2-21)
--   3. Payment state guard (BR052) and the charity-fund needs_fare_help gate (BR053)
--      (10A P1-1, P2-13, P3-3; 10B P2-12)
--   4. Block and session invariants: is_blocked on every accept path, no cancel after pickup,
--      a password change revokes the other sessions, mission changes notify live_board, and the
--      stale sweep takes a row lock and watches the rider's GPS (10A P2-7, P2-8, P2-11, P2-14,
--      P2-23, P3-10)
--   5. The health questionnaire has no duplicate question, and the hot read paths are indexed
--      (10C P1-6)
--
-- Every statement is re-runnable. schema_version records the file at the end.
-- Owner: see docs/packages.json

-- ---------------------------------------------------------------
-- 1a. confirm_pickup: same contract as 0015, plus the stage reset. The pickup code has its own
--     five-attempt budget, and moving to the arrival stage starts that stage with a clean slate.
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

    -- Pickup is confirmed: the counter's arrival code starts with a fresh five-attempt budget.
    UPDATE mission
       SET pickup_at = now(), code_attempts = 0, code_locked_at = NULL
     WHERE mission_id = p_mission_id
    RETURNING pickup_at INTO p_pickup_at;
END $$;

-- ---------------------------------------------------------------
-- 1b. arrival_at_counter: same contract as 0015, plus the stage reset (the drop-off code gets its
--     own five attempts instead of inheriting the counter's typos).
-- ---------------------------------------------------------------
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

-- 1c. confirm_dropoff: same contract as 0015, plus the reset so a closed mission is never left in
--     a locked state that a later reader mistakes for a live problem.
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
-- 1d. unlock_mission_code: the action behind "contact ops". A human at the BloodRide desk clears
--     the lock after they have spoken to the donor and the rider. The mission status does not
--     move, so the forward-only trigger stays untouched; the audit line is a mission_event row
--     stamped by ops, which also resets the stalled clock because both read max(changed_at).
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION unlock_mission_code(
    p_mission_id int,
    p_ops_user_id int,
    p_note text DEFAULT NULL)
RETURNS TABLE (mission_id int, request_id int, code_attempts int, unlocked_at timestamptz)
LANGUAGE plpgsql AS $$
DECLARE
    v_status  text;
    v_req_id  int;
    v_seq     int;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM app_user u
                    WHERE u.user_id = p_ops_user_id AND u.account_type = 'admin') THEN
        RAISE EXCEPTION 'not_ops: user % may not unlock a mission code', p_ops_user_id
              USING ERRCODE = 'BR034';
    END IF;

    SELECT m.status, m.request_id INTO v_status, v_req_id
      FROM mission m WHERE m.mission_id = p_mission_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;

    UPDATE mission AS m
       SET code_locked_at = NULL, code_attempts = 0
     WHERE m.mission_id = p_mission_id;

    SELECT coalesce(max(e.seq), 0) + 1 INTO v_seq
      FROM mission_event e WHERE e.mission_id = p_mission_id;
    INSERT INTO mission_event (mission_id, seq, from_status, to_status, changed_at)
    VALUES (p_mission_id, v_seq, v_status, v_status, now());

    PERFORM pg_notify('live_board', v_req_id::text);

    RETURN QUERY
    SELECT m.mission_id, m.request_id, m.code_attempts, now()
      FROM mission m WHERE m.mission_id = p_mission_id;
END $$;

-- ---------------------------------------------------------------
-- 2a. ops_ack: a human closed an attention item. One row per (kind, target) and the view stops
--     listing it. The note is the audit trail: "called the donor, they are fine".
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ops_ack (
    kind      text NOT NULL,
    target_id bigint NOT NULL,
    acked_by  int REFERENCES app_user(user_id),
    note      text CHECK (note IS NULL OR char_length(note) <= 500),
    acked_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (kind, target_id)
);

GRANT SELECT, INSERT ON ops_ack TO bloodride_ops;

-- ---------------------------------------------------------------
-- 2b. v_ops_attention, rewritten:
--       no_rider       only for missions that actually asked for a ride
--       stalled_trip   never for a donor who is resting; 90 minutes at the counter, 20 otherwise
--       fare_help      a family that asked for help and no fund has covered it yet
--       unwell/collusion/tele-recruit disappear once an operator acknowledges them
-- ---------------------------------------------------------------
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
   AND m.ride_requested = true
   AND m.status IN ('reserved', 'en_route') AND m.created_at < now() - interval '5 minutes'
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
UNION ALL
SELECT 'fare_help', m.mission_id,
       'Mission ' || m.mission_id || ' (request ' || r.request_id || ') asked for fare help and no fund covers it',
       m.created_at, r.hospital_id
  FROM mission m JOIN blood_request r USING (request_id)
 WHERE r.needs_fare_help = true
   AND m.fare_payer IS NULL
   AND m.status NOT IN ('completed', 'cancelled', 'failed_screening')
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
                    WHERE oa.kind = 'tele_recruit_needed' AND oa.target_id = r.request_id);

-- ---------------------------------------------------------------
-- 3a. confirm_ride_payment: the state machine, in the database.
--     pending -> paid, pending -> failed, paid -> refunded. A repeated status is a no-op (gateway
--     retries must not fail), and everything else is BR052. BR045 keeps meaning "a phone number in
--     masked chat" and nothing else.
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE confirm_ride_payment(
    p_gateway_ref text,
    p_trx_id text,
    p_status text,
    INOUT p_mission_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_current text;
    v_req_id  int;
BEGIN
    IF p_status IS NULL OR p_status NOT IN ('paid', 'failed', 'refunded') THEN
        RAISE EXCEPTION 'invalid_payment_status: % is not a payment status', p_status
              USING ERRCODE = 'BR052';
    END IF;

    SELECT status INTO v_current
      FROM ride_payment WHERE gateway_ref = p_gateway_ref
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'payment_not_found: %', p_gateway_ref USING ERRCODE = 'BR003';
    END IF;

    IF v_current = p_status THEN
        -- idempotent repeat of the same answer: nothing changes, the caller still gets the id
        SELECT rp.mission_id INTO p_mission_id
          FROM ride_payment rp WHERE rp.gateway_ref = p_gateway_ref;
        RETURN;
    END IF;

    IF NOT (
           (v_current = 'pending' AND p_status IN ('paid', 'failed'))
        OR (v_current = 'paid' AND p_status = 'refunded')
    ) THEN
        RAISE EXCEPTION 'invalid_payment_status: cannot move a payment from % to %', v_current, p_status
              USING ERRCODE = 'BR052';
    END IF;

    UPDATE ride_payment
       SET status  = p_status,
           trx_id  = coalesce(nullif(btrim(p_trx_id), ''), trx_id),
           paid_at = CASE WHEN p_status = 'paid' THEN coalesce(paid_at, now()) ELSE paid_at END
     WHERE gateway_ref = p_gateway_ref
    RETURNING mission_id INTO p_mission_id;

    SELECT request_id INTO v_req_id FROM mission WHERE mission_id = p_mission_id;
    IF v_req_id IS NOT NULL THEN
        PERFORM pg_notify('live_board', v_req_id::text);
    END IF;
END $$;

-- ---------------------------------------------------------------
-- 3b. sponsor_mission_fare: a fund may only pay a ride the family asked help for (BR053). Without
--     this, any family could drain a campus fund with one tap (10B P2-12).
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE sponsor_mission_fare(
    p_mission_id int,
    p_fund_id int,
    p_actor_id int,
    INOUT p_amount_bdt int DEFAULT NULL,
    INOUT p_new_balance int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_payer   text;
    v_help    boolean;
    v_balance int;
    v_fare    int;
BEGIN
    SELECT m.fare_payer, r.needs_fare_help
      INTO v_payer, v_help
      FROM mission m JOIN blood_request r USING (request_id)
     WHERE m.mission_id = p_mission_id
       FOR UPDATE OF m;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF v_payer = 'charity_fund' THEN
        RAISE EXCEPTION 'already_sponsored: mission % fare is already covered', p_mission_id
              USING ERRCODE = 'BR042';
    END IF;
    IF NOT coalesce(v_help, false) THEN
        RAISE EXCEPTION 'fare_help_not_requested: the family did not ask a fund to cover mission %',
              p_mission_id USING ERRCODE = 'BR053';
    END IF;

    SELECT coalesce(sum(quoted_fare_bdt), 0)::int INTO v_fare
      FROM trip WHERE mission_id = p_mission_id;
    IF v_fare <= 0 THEN
        SELECT coalesce(min_fare_bdt, 80) INTO v_fare
          FROM fare_rate ORDER BY effective_from DESC LIMIT 1;
        v_fare := coalesce(v_fare, 80);
    END IF;

    SELECT balance_bdt INTO v_balance
      FROM charity_fund WHERE fund_id = p_fund_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'fund_not_found: %', p_fund_id USING ERRCODE = 'BR003';
    END IF;
    IF v_balance < v_fare THEN
        RAISE EXCEPTION 'insufficient_funds: fund % has Tk % but mission needs Tk %',
              p_fund_id, v_balance, v_fare USING ERRCODE = 'BR041';
    END IF;

    UPDATE charity_fund
       SET balance_bdt = balance_bdt - v_fare
     WHERE fund_id = p_fund_id
    RETURNING balance_bdt INTO p_new_balance;

    INSERT INTO charity_ledger (fund_id, entry_type, amount_bdt, mission_id, note, created_by)
    VALUES (p_fund_id, 'ride_subsidy', v_fare, p_mission_id, 'Ride fare covered for family', p_actor_id);

    UPDATE mission
       SET fare_payer = 'charity_fund', subsidy_fund_id = p_fund_id
     WHERE mission_id = p_mission_id;

    p_amount_bdt := v_fare;
END $$;

-- ---------------------------------------------------------------
-- 4a. donor_cancel_mission: same contract as 0005, but not after pickup. Once the rider is
--     standing next to the donor, cancelling strands them; the ops desk handles that case.
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE donor_cancel_mission(
    p_request_id int,
    p_donor_id int,
    INOUT p_promoted_donor_id int DEFAULT NULL,
    INOUT p_promoted_mission_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status       text;
    v_bags         int;
    v_mission_id   int;
    v_pickup_at    timestamptz;
    v_backup_id    int;
    v_active       int;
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

    UPDATE mission
       SET status = 'cancelled'
     WHERE mission_id = v_mission_id;

    UPDATE donor_alert
       SET response = 'declined', responded_at = now()
     WHERE request_id = p_request_id AND donor_id = p_donor_id;

    -- Promote the earliest backup donor who is still eligible, cleared, and free.
    SELECT a.donor_id INTO v_backup_id
      FROM donor_alert a
      JOIN donor d ON d.user_id = a.donor_id
     WHERE a.request_id = p_request_id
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

-- ---------------------------------------------------------------
-- 4b. start_session: a blocked number cannot sign in with a password either. The OTP path already
--     refused (start_otp_session, 0016); this closes the other door.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION start_session(p_phone text, p_password text)
RETURNS TABLE (token text, user_id int, account_type text)
LANGUAGE plpgsql AS $$
DECLARE
    v_user app_user%ROWTYPE;
BEGIN
    SELECT * INTO v_user FROM app_user u WHERE u.phone = p_phone;
    IF NOT FOUND OR v_user.password_hash IS NULL
       OR v_user.password_hash <> crypt(p_password, v_user.password_hash) THEN
        RAISE EXCEPTION 'bad_login: wrong phone number or password' USING ERRCODE = 'BR013';
    END IF;
    IF v_user.is_blocked THEN
        RAISE EXCEPTION 'phone_blocked: % is blocked', p_phone USING ERRCODE = 'BR015';
    END IF;
    DELETE FROM user_session s WHERE s.user_id = v_user.user_id AND s.expires_at < now();
    RETURN QUERY
    INSERT INTO user_session (user_id) VALUES (v_user.user_id)
    RETURNING user_session.token, user_session.user_id, v_user.account_type;
END $$;

-- ---------------------------------------------------------------
-- 4c. register_donor: same contract as 0015, plus the block check when a guest number is upgraded.
--     A blocked guest stays a guest: otherwise "sign up" is a way around the two-report block.
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE register_donor(
    p_full_name text, p_phone text, p_password text, p_blood_group text,
    p_lat double precision, p_lng double precision, p_community_id int,
    p_invite_code text DEFAULT NULL, INOUT p_user_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_type        text;
    v_blocked     boolean;
    v_inviter     int;
    v_circle      int := p_community_id;
    v_join_policy text;
    v_exists      boolean;
BEGIN
    SELECT user_id, account_type, is_blocked INTO p_user_id, v_type, v_blocked
      FROM app_user WHERE phone = p_phone FOR UPDATE;
    v_exists := FOUND;
    IF FOUND AND v_type <> 'guest' THEN
        RAISE EXCEPTION 'phone_taken: % already has an account', p_phone USING ERRCODE = 'BR014';
    END IF;
    IF v_exists AND coalesce(v_blocked, false) THEN
        RAISE EXCEPTION 'phone_blocked: % is blocked from creating an account', p_phone
              USING ERRCODE = 'BR015';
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

-- ---------------------------------------------------------------
-- 4d. accept_request: same contract as routines.sql, plus the block check on the donor's account.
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
                      AND (hv.valid_until IS NULL OR hv.valid_until >= current_date)) THEN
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

-- ---------------------------------------------------------------
-- 4e. accept_mission: same contract as 0017, plus the block check on the rider's account.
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
-- 4f. donors_in_ring: same contract as 0008, plus "a blocked account is never alerted".
-- ---------------------------------------------------------------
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

-- ---------------------------------------------------------------
-- 4g. send_circle_wave: same contract as 0008, plus the block filter on the circle wave.
-- ---------------------------------------------------------------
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

-- ---------------------------------------------------------------
-- 4h. report_user: same contract as routines.sql, plus what a block actually has to do. A blocked
--     number loses its open session immediately and is taken off the alert list, so the block is
--     not cosmetic for the next page load.
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE report_user(
    p_request_id int, p_from_user int, p_about_user int, p_reason text,
    INOUT p_reports int DEFAULT NULL, INOUT p_blocked boolean DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_ok boolean;
BEGIN
    IF p_reason NOT IN ('pressure', 'spam', 'offensive', 'other') THEN
        RAISE EXCEPTION 'bad_reason: % (pressure, spam, offensive, other)', p_reason USING ERRCODE = 'BR031';
    END IF;
    SELECT EXISTS (
        SELECT 1 FROM blood_request r WHERE r.request_id = p_request_id AND r.requester_id = p_from_user
        UNION ALL
        SELECT 1 FROM donor_alert a WHERE a.request_id = p_request_id AND a.donor_id = p_from_user
        UNION ALL
        SELECT 1 FROM mission m WHERE m.request_id = p_request_id AND m.rider_id = p_from_user
    ) AND EXISTS (
        SELECT 1 FROM blood_request r WHERE r.request_id = p_request_id AND r.requester_id = p_about_user
        UNION ALL
        SELECT 1 FROM donor_alert a WHERE a.request_id = p_request_id AND a.donor_id = p_about_user
        UNION ALL
        SELECT 1 FROM mission m WHERE m.request_id = p_request_id AND m.rider_id = p_about_user
    ) INTO v_ok;
    IF NOT v_ok THEN
        RAISE EXCEPTION 'not_on_request: both people must be part of request %', p_request_id
              USING ERRCODE = 'BR037';
    END IF;

    INSERT INTO report (request_id, from_user_id, about_user_id, reason)
    VALUES (p_request_id, p_from_user, p_about_user, p_reason)
    ON CONFLICT (request_id, from_user_id, about_user_id) DO NOTHING;

    SELECT count(DISTINCT from_user_id) INTO p_reports FROM report WHERE about_user_id = p_about_user;
    IF p_reports >= 2 THEN
        UPDATE app_user SET is_blocked = true WHERE user_id = p_about_user AND NOT is_blocked;
        UPDATE donor SET is_available = false WHERE user_id = p_about_user;
        DELETE FROM user_session WHERE user_id = p_about_user;
        p_blocked := true;
    ELSE
        p_blocked := false;
    END IF;
END $$;

-- ---------------------------------------------------------------
-- 4i. change_password: the signature gains p_keep_token, so the old three-argument function is
--     dropped first (a default argument does not replace a narrower signature). Every session
--     except the one that made the change is revoked.
-- ---------------------------------------------------------------
DROP FUNCTION IF EXISTS change_password(int, text, text);
CREATE OR REPLACE FUNCTION change_password(
    p_user_id int,
    p_current_password text,
    p_new_password text,
    p_keep_token text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
    v_user app_user%ROWTYPE;
BEGIN
    SELECT * INTO v_user FROM app_user u WHERE u.user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'user_not_found: %', p_user_id USING ERRCODE = 'BR003';
    END IF;
    IF v_user.password_hash IS NULL
       OR v_user.password_hash <> crypt(coalesce(p_current_password, ''), v_user.password_hash) THEN
        RAISE EXCEPTION 'wrong_password: the current password is not correct' USING ERRCODE = 'BR050';
    END IF;
    IF p_new_password IS NULL OR length(p_new_password) < 8 THEN
        RAISE EXCEPTION 'weak_password: use at least 8 characters' USING ERRCODE = 'BR051';
    END IF;
    IF lower(btrim(p_new_password)) IN ('bloodride123', 'sprint2-login', 'password', '12345678')
       OR p_new_password = p_current_password THEN
        RAISE EXCEPTION 'weak_password: choose a password that is not a shared demo password'
              USING ERRCODE = 'BR051';
    END IF;

    UPDATE app_user
       SET password_hash      = crypt(p_new_password, gen_salt('bf')),
           must_change_password = false,
           password_changed_at  = now()
     WHERE user_id = p_user_id;

    DELETE FROM user_session
     WHERE user_id = p_user_id
       AND (p_keep_token IS NULL OR token <> p_keep_token);
    RETURN true;
END $$;

-- ---------------------------------------------------------------
-- 4j. Mission changes reach live_board. Until now only donor_alert and blood_request notified,
--     so a family's board and a rider's cockpit went stale until an unrelated event fired.
--     Two triggers, not one: PostgreSQL refuses a transition table on a trigger with more than
--     one event, and it also refuses one on a column-specific UPDATE. A statement-level trigger
--     with no column list costs nothing when no row changed (changed_rows is empty).
-- ---------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_notify_live_board_mission_ins ON mission;
CREATE TRIGGER trg_notify_live_board_mission_ins
    AFTER INSERT ON mission
    REFERENCING NEW TABLE AS changed_rows
    FOR EACH STATEMENT EXECUTE FUNCTION notify_live_board();

DROP TRIGGER IF EXISTS trg_notify_live_board_mission_upd ON mission;
CREATE TRIGGER trg_notify_live_board_mission_upd
    AFTER UPDATE ON mission
    REFERENCING NEW TABLE AS changed_rows
    FOR EACH STATEMENT EXECUTE FUNCTION notify_live_board();

-- ---------------------------------------------------------------
-- 4k. sweep_stale_missions: same contract as 0007, but the stale rows are locked (two workers, or
--     a worker and a counter click, must not both cancel one mission) and the rider's last GPS fix
--     counts as movement. A trip that is being ridden is not stale.
-- ---------------------------------------------------------------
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
          LEFT JOIN rider rd ON rd.user_id = m.rider_id
         WHERE m.status IN ('reserved', 'en_route', 'at_hospital', 'resting', 'returning')
           AND (p_hospital_id IS NULL OR r.hospital_id = p_hospital_id)
           AND greatest(
                   m.created_at,
                   coalesce(m.pickup_at, m.created_at),
                   coalesce(m.donated_at, m.created_at),
                   coalesce(rd.location_at, m.created_at),
                   coalesce((SELECT max(e.changed_at) FROM mission_event e WHERE e.mission_id = m.mission_id), m.created_at)
               ) < now() - make_interval(hours => p_stale_hours)
           FOR UPDATE OF m SKIP LOCKED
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

-- ---------------------------------------------------------------
-- 5a. One question, one fact. too_young_or_light is age only (underweight_50kg already asks the
--     weight), and recent_antibiotics_14d is merged into fever_2w. The sort numbers are renumbered
--     so the questionnaire reads 1..7 with no gap.
-- ---------------------------------------------------------------
UPDATE health_question SET question = 'Are you under 18 or over 60?' WHERE q_key = 'too_young_or_light';
UPDATE health_question
   SET question = 'Fever, cold, dengue, typhoid, or antibiotics in the last 14 days?',
       block_days = 14,
       active = true
 WHERE q_key = 'fever_2w';
DELETE FROM health_question WHERE q_key = 'recent_antibiotics_14d';
UPDATE health_question SET sort = 1 WHERE q_key = 'too_young_or_light';
UPDATE health_question SET sort = 2 WHERE q_key = 'fever_2w';
UPDATE health_question SET sort = 3 WHERE q_key = 'tattoo_6m';
UPDATE health_question SET sort = 4 WHERE q_key = 'ever_hiv';
UPDATE health_question SET sort = 5 WHERE q_key = 'injected_drugs';
UPDATE health_question SET sort = 6 WHERE q_key = 'underweight_50kg';
UPDATE health_question SET sort = 7 WHERE q_key = 'low_hb_anemia_history';

-- ---------------------------------------------------------------
-- 5b. Indexes for the read paths the worker and the alerts screen use on every tick. Each is
--     IF NOT EXISTS so a database that already has an equivalent index is untouched.
-- ---------------------------------------------------------------
CREATE INDEX IF NOT EXISTS sms_outbox_created_desc_idx
    ON sms_outbox (created_at DESC);

CREATE INDEX IF NOT EXISTS device_push_token_user_active_idx
    ON device_push_token (user_id, is_active);

CREATE INDEX IF NOT EXISTS donor_alert_request_donor_idx
    ON donor_alert (request_id, donor_id);

INSERT INTO schema_version (version)
VALUES ('0018_production_audit_fixes')
ON CONFLICT DO NOTHING;
