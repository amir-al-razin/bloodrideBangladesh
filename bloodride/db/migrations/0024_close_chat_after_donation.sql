-- 0024: close the masked family/donor chat when the donation is done.
--
-- blood_request already had a 'closed' status and send_message already refused it, but no
-- procedure ever moved a fulfilled request to 'closed'. record_outcome now does so after a
-- donated outcome once all bags_needed donations are recorded (one bag closes immediately;
-- a multi-bag request waits for the last bag). Cancelled/expired requests already close.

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

        -- Masked chat closes once the donation is done. For a multi-bag request it waits until
        -- every needed bag has a donation from a live mission, so another donor's thread stays open.
        UPDATE blood_request r
           SET status = 'closed'
         WHERE r.request_id = v_req_id
           AND r.status IN ('open', 'searching', 'filled')
           AND (
               SELECT count(DISTINCT d.mission_id)
                 FROM donation d
                 JOIN mission dm ON dm.mission_id = d.mission_id
                WHERE dm.request_id = v_req_id
                  AND dm.status NOT IN ('cancelled', 'failed_screening')
           ) >= r.bags_needed;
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

INSERT INTO schema_version (version) VALUES ('0024_close_chat_after_donation') ON CONFLICT DO NOTHING;
