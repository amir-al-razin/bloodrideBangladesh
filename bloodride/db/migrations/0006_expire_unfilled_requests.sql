-- Bug 14: let an unfilled request expire once its needed_by time has passed (plus grace).
-- Expired requests leave the staff approval queue and cannot be accepted.
ALTER TABLE blood_request DROP CONSTRAINT IF EXISTS blood_request_status_check;
ALTER TABLE blood_request
  ADD CONSTRAINT blood_request_status_check
  CHECK (status IN ('open', 'searching', 'filled', 'closed', 'cancelled', 'expired'));

CREATE OR REPLACE VIEW v_slip_review_queue AS
SELECT s.slip_id, s.image_path, s.check_status AS reader_result, r.request_id, r.hospital_id,
       r.blood_group, r.bags_needed, r.urgency, r.needed_by,
       h.name AS hospital, u.full_name AS requester, u.phone, r.created_at, r.escalated_at,
       floor(extract(epoch FROM now() - r.created_at) / 60)::int AS minutes_waiting
  FROM requisition_slip s
  JOIN blood_request r USING (slip_id)
  JOIN hospital h USING (hospital_id)
  JOIN app_user u ON u.user_id = r.requester_id
 WHERE s.check_status IN ('needs_review', 'auto_verified')
   AND r.status NOT IN ('cancelled', 'expired', 'closed')
 ORDER BY r.escalated_at IS NULL, r.created_at;

-- Keep accept_request refusing expired requests with BR006.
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

CREATE OR REPLACE FUNCTION expire_stale_requests(p_grace_hours int DEFAULT 2)
RETURNS TABLE(request_id int)
LANGUAGE plpgsql AS $$
BEGIN
    RETURN QUERY
    WITH expired AS (
        UPDATE blood_request r
           SET status = 'expired'
         WHERE r.status IN ('open', 'searching')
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

INSERT INTO schema_version (version) VALUES ('0006_expire_unfilled_requests') ON CONFLICT DO NOTHING;
