-- 0029: fixes found reviewing 0021-0028.
--
--  1. 0024 set blood_request.status = 'closed' after the last donation. Screens read 'filled' to say
--     "donor found", so the family page went back to "still looking" after a successful donation.
--     record_outcome is restored to 0020; send_message now closes the chat by counting donations.
--  2. A self-travel donor stayed 'resting' until the 6-hour sweep CANCELLED the mission. It is now
--     completed once the rest is over. Escorted missions are untouched.
--  3. A drop-off with no GPS fix completes the mission, so 0022 could never show it to Ops.
--  4. Acknowledging a stall, a code lock or a missing rider hid every later one on that mission.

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
    -- chat is over once every needed bag has been donated; the request itself keeps its status
    IF (SELECT count(*) FROM donation dn JOIN mission dm ON dm.mission_id = dn.mission_id
         WHERE dm.request_id = p_request_id)
       >= (SELECT bags_needed FROM blood_request WHERE request_id = p_request_id) THEN
        RAISE EXCEPTION 'request_closed: request % has its donations', p_request_id USING ERRCODE = 'BR006';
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

CREATE OR REPLACE FUNCTION complete_self_travel_missions(p_hospital_id int DEFAULT NULL)
RETURNS TABLE(mission_id int, request_id int)
LANGUAGE sql AS $$
    UPDATE mission m
       SET status = 'completed'
      FROM blood_request r
     WHERE r.request_id = m.request_id
       AND (p_hospital_id IS NULL OR r.hospital_id = p_hospital_id)
       AND m.status = 'resting'
       AND m.travel_mode = 'self'
       AND m.rider_id IS NULL
       AND m.donated_at + make_interval(mins => m.rest_minutes) <= now()
    RETURNING m.mission_id, m.request_id
$$;

CREATE OR REPLACE FUNCTION sweep_stale_missions(
    p_hospital_id int DEFAULT NULL,
    p_stale_hours int DEFAULT 6)
RETURNS TABLE(mission_id int, request_id int)
LANGUAGE plpgsql AS $$
BEGIN
    -- a self-travel donation that is over must be completed first, never swept into 'cancelled'
    PERFORM complete_self_travel_missions(p_hospital_id);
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
                    WHERE oa.kind = 'no_rider' AND oa.target_id = m.mission_id
                      AND oa.acked_at >= coalesce(m.rider_released_at, m.created_at))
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
                    WHERE oa.kind = 'stalled_trip' AND oa.target_id = m.mission_id
                      AND oa.acked_at >= greatest(m.created_at,
                            coalesce((SELECT max(e.changed_at) FROM mission_event e
                                       WHERE e.mission_id = m.mission_id), m.created_at)))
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
                    WHERE oa.kind = 'code_locked' AND oa.target_id = m.mission_id
                      AND oa.acked_at >= m.code_locked_at)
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
   AND NOT EXISTS (SELECT 1 FROM ops_ack oa
                    WHERE oa.kind = 'gps_bypass' AND oa.target_id = m.mission_id);

INSERT INTO schema_version (version) VALUES ('0029_review_fixes') ON CONFLICT DO NOTHING;
