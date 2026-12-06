-- Bug 13: when an accepted donor drops out before reaching the counter, promote the
-- earliest still-eligible backup donor automatically under the same request row lock.
-- If no eligible backup exists, reopen the request to 'searching' so widening rounds resume.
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

    SELECT mission_id INTO v_mission_id
      FROM mission
     WHERE request_id = p_request_id
       AND donor_id = p_donor_id
       AND status IN ('reserved', 'en_route')
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'cannot_cancel: donor % has no cancellable mission on request %',
              p_donor_id, p_request_id USING ERRCODE = 'BR031';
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

INSERT INTO schema_version (version) VALUES ('0005_donor_cancel_and_backup_promotion') ON CONFLICT DO NOTHING;
