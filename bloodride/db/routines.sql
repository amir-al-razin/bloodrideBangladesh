-- BloodRide procedures and functions (Sprint 1).
-- Owners: Mostafa (search, alert wave, submit_request), Farhan (accept_request), Ayman (auto_check_slip).
-- Named errors (SQLSTATE class BR):
--   BR003 request_not_found   BR004 alert_not_found   BR006 request_closed   BR007 already_responded

-- ---------------------------------------------------------------
-- submit_request: save the slip and the request together.
-- A phone number that is not registered yet becomes a guest account.
-- A reused slip image fails on requisition_slip.image_hash (unique).
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE submit_request(
    p_hospital_id int, p_full_name text, p_phone text,
    p_blood_group text, p_bags int, p_urgency text, p_needed_by timestamptz,
    p_image_path text, p_image_hash text,
    p_community_id int DEFAULT NULL, p_community_code text DEFAULT NULL,
    INOUT p_request_id int DEFAULT NULL, INOUT p_token text DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_user int;
    v_slip int;
    v_verified boolean := false;
BEGIN
    IF EXISTS (SELECT 1 FROM app_user WHERE phone = p_phone AND is_blocked) THEN
        RAISE EXCEPTION 'phone_blocked: % may not send requests', p_phone USING ERRCODE = 'BR015';
    END IF;
    SELECT user_id INTO v_user FROM app_user WHERE phone = p_phone;
    IF NOT FOUND THEN
        INSERT INTO app_user (full_name, phone, account_type)
        VALUES (p_full_name, p_phone, 'guest')
        RETURNING user_id INTO v_user;
    END IF;

    -- The circle claim is honoured only with a real family code. Without one the claim is kept
    -- but marked unverified, so no round 0 is sent (docs/DECISIONS.md, 1 Dec).
    IF p_community_id IS NOT NULL AND p_community_code IS NOT NULL THEN
        UPDATE community_invite
           SET uses_left = uses_left - 1
         WHERE code = upper(btrim(p_community_code))
           AND community_id = p_community_id
           AND kind = 'family'
           AND (expires_at IS NULL OR expires_at > now())
           AND (uses_left IS NULL OR uses_left > 0)
        RETURNING true INTO v_verified;
        v_verified := coalesce(v_verified, false);
    END IF;

    INSERT INTO requisition_slip (image_path, image_hash)
    VALUES (p_image_path, p_image_hash)
    RETURNING slip_id INTO v_slip;

    INSERT INTO blood_request (slip_id, hospital_id, requester_id, blood_group,
                               bags_needed, urgency, needed_by, community_id, community_verified)
    VALUES (v_slip, p_hospital_id, v_user, p_blood_group, p_bags, p_urgency, p_needed_by,
            p_community_id, v_verified)
    RETURNING request_id, tracking_token INTO p_request_id, p_token;
END $$;

-- ---------------------------------------------------------------
-- set_health_verdict: the only way a verdict is written. Takes the keys the donor said yes to,
-- applies the rules in health_question, and stores the VERDICT only. The answers themselves are
-- thrown away inside this procedure and are never written to any table.
-- ---------------------------------------------------------------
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

-- ---------------------------------------------------------------
-- auto_check_slip: decides auto_verified or needs_review from the OCR text.
-- Checks: hospital name, blood group, a date in the last 7 days, a doctor's
-- registration number. Reuse is already blocked by image_hash UNIQUE.
-- Never overrides an admin decision.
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
    m        text[];
BEGIN
    SELECT * INTO v_req FROM blood_request WHERE slip_id = p_slip_id;
    SELECT name INTO v_hosp FROM hospital WHERE hospital_id = v_req.hospital_id;

    -- normalise: upper case, one space, "AB -ve" / "AB negative" / "AB−" -> "AB-"
    v_txt := upper(coalesce(p_ocr_text, ''));
    v_txt := replace(replace(v_txt, '−', '-'), '–', '-');
    v_txt := regexp_replace(v_txt, '\s+', ' ', 'g');
    v_txt := regexp_replace(v_txt, '\(?\s*(POSITIVE|POS|\+\s*VE)\s*\)?', '+', 'g');
    v_txt := regexp_replace(v_txt, '\(?\s*(NEGATIVE|NEG|-\s*VE)\s*\)?', '-', 'g');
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

    -- 3. a date (dd/mm/yyyy, dd-mm-yyyy or dd.mm.yyyy) within the last 7 days
    FOR m IN SELECT regexp_matches(v_txt, '([0-3]?[0-9])[/.-]([01]?[0-9])[/.-](20[0-9]{2})', 'g') LOOP
        BEGIN
            v_date := make_date(m[3]::int, m[2]::int, m[1]::int);
        EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
            CONTINUE;   -- not a real date, try the next match
        END;
        EXIT WHEN v_date BETWEEN current_date - 7 AND current_date;
        v_date := NULL;
    END LOOP;
    IF v_date IS NULL THEN
        v_failed := array_append(v_failed, 'date');
    END IF;

    -- 4. a doctor's registration number (e.g. "BMDC Reg No: A-12345")
    v_reg := substring(v_txt FROM '(?:BMDC|REG(?:ISTRATION)?)[^0-9A-Z]{0,12}(?:NO\.?)?[^0-9A-Z]{0,4}((?:[A-Z]-?)?[0-9]{3,6})');
    IF v_reg IS NULL THEN
        v_failed := array_append(v_failed, 'doctor_reg_no');
    END IF;

    UPDATE requisition_slip s
       SET check_status  = CASE WHEN cardinality(v_failed) = 0 THEN 'auto_verified' ELSE 'needs_review' END,
           issued_on     = coalesce(v_date, s.issued_on),
           doctor_reg_no = coalesce(v_reg, s.doctor_reg_no)
     WHERE s.slip_id = p_slip_id
       AND s.check_status = 'needs_review';            -- never override an admin decision

    RETURN QUERY SELECT s.check_status, v_failed FROM requisition_slip s WHERE s.slip_id = p_slip_id;
END $$;

-- ---------------------------------------------------------------
-- review_slip: a staff member of the request's hospital (or a BloodRide admin)
-- approves the slip, which lets alerts go out, or rejects a fake one, which
-- cancels the request. A slip can only be decided once.
-- Named errors: BR008 not_allowed   BR012 already_reviewed
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE review_slip(p_slip_id int, p_user_id int, p_approve boolean)
LANGUAGE plpgsql AS $$
DECLARE
    v_hospital int;
    v_check    text;
BEGIN
    SELECT r.hospital_id, s.check_status INTO v_hospital, v_check
      FROM requisition_slip s JOIN blood_request r USING (slip_id)
     WHERE s.slip_id = p_slip_id
       FOR UPDATE OF s;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'request_not_found: slip %', p_slip_id USING ERRCODE = 'BR003';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM app_user WHERE user_id = p_user_id AND account_type = 'admin')
       AND NOT EXISTS (SELECT 1 FROM hospital_staff WHERE user_id = p_user_id AND hospital_id = v_hospital) THEN
        RAISE EXCEPTION 'not_allowed: user % cannot review requests of hospital %', p_user_id, v_hospital
              USING ERRCODE = 'BR008';
    END IF;
    IF v_check NOT IN ('needs_review', 'auto_verified') THEN
        RAISE EXCEPTION 'already_reviewed: slip % is already %', p_slip_id, v_check USING ERRCODE = 'BR012';
    END IF;

    UPDATE requisition_slip
       SET check_status = CASE WHEN p_approve THEN 'verified' ELSE 'rejected' END,
           reviewed_by = p_user_id, reviewed_at = now()
     WHERE slip_id = p_slip_id;
    IF NOT p_approve THEN
        UPDATE blood_request SET status = 'cancelled' WHERE slip_id = p_slip_id;
    END IF;
    -- tell the patient's open tracking page
    PERFORM pg_notify('live_board', request_id::text) FROM blood_request WHERE slip_id = p_slip_id;
END $$;

-- ---------------------------------------------------------------
-- donors_in_ring: eligible donors of the request's blood group within
-- p_max_km of the hospital, nearest first, not alerted for this request yet.
-- ---------------------------------------------------------------
-- ---------------------------------------------------------------
-- Alert limits (phase 1, slice 6). A donor decides how often and how far; the search obeys.
-- Named errors: BR036 relay_closed
-- ---------------------------------------------------------------

-- in_quiet_hours: '22:00-07:00' means quiet from ten at night until seven in the morning,
-- Dhaka time, wrapping over midnight. Anything malformed is treated as "no quiet hours".
CREATE OR REPLACE FUNCTION in_quiet_hours(p_quiet text, p_at time DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN p_quiet IS NULL OR p_quiet !~ '^[0-2][0-9]:[0-5][0-9]-[0-2][0-9]:[0-5][0-9]$' THEN false
        ELSE (
            SELECT CASE WHEN x.qs <= x.qe THEN x.t >= x.qs AND x.t < x.qe
                        ELSE x.t >= x.qs OR x.t < x.qe END
              FROM (SELECT split_part(p_quiet, '-', 1)::time AS qs,
                           split_part(p_quiet, '-', 2)::time AS qe,
                           -- p_at exists so the rule can be tested at any minute; production passes nothing
                           coalesce(p_at, (now() AT TIME ZONE 'Asia/Dhaka')::time) AS t) x
        )
    END
$$;

-- donor_will_take_alert: the three limits, in one predicate, so the search and the circle round
-- cannot drift apart. Emergency bypasses quiet hours only: at 3 am, a haemorrhage is still a
-- haemorrhage, and the donor said yes to emergencies when they signed up (docs/DECISIONS.md).
CREATE OR REPLACE FUNCTION donor_will_take_alert(
    p_donor int, p_urgency text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT coalesce((
        SELECT (NOT in_quiet_hours(d.quiet_hours) OR p_urgency = 'emergency')
           AND (SELECT count(*) FROM donor_alert a
                 WHERE a.donor_id = d.user_id AND a.sent_at > now() - interval '7 days')
               < d.alerts_per_week
          FROM donor d WHERE d.user_id = p_donor), false)
$$;

CREATE OR REPLACE FUNCTION donors_in_ring(p_request_id int, p_max_km numeric)
RETURNS TABLE (donor_id int, distance_km numeric)
LANGUAGE sql STABLE AS $$
    SELECT d.user_id,
           round((ST_Distance(d.home_location, h.location) / 1000)::numeric, 2)
      FROM blood_request r
      JOIN hospital h USING (hospital_id)
      JOIN donor d ON d.blood_group = r.blood_group
      JOIN health_verdict hv ON hv.donor_id = d.user_id     -- a donor who may not donate is never alerted
     WHERE r.request_id = p_request_id
       AND hv.verdict = 'can_donate'
       AND (hv.valid_until IS NULL OR hv.valid_until >= current_date)
       AND d.is_available
       AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= current_date)
       AND d.user_id <> r.requester_id
       AND NOT EXISTS (SELECT 1 FROM mission am
                        WHERE am.donor_id = d.user_id
                          AND am.status NOT IN ('completed', 'cancelled', 'failed_screening'))
       AND ST_DWithin(d.home_location, h.location, least(p_max_km, d.max_km) * 1000)
       AND donor_will_take_alert(d.user_id, r.urgency)
       AND NOT EXISTS (SELECT 1 FROM donor_alert a
                        WHERE a.request_id = r.request_id AND a.donor_id = d.user_id)
     ORDER BY ST_Distance(d.home_location, h.location)
$$;


-- ---------------------------------------------------------------
-- send_circle_wave: round 0. Before any map circle is drawn, the donors who belong to the
-- community the family named are alerted, nearest first. It needs a VERIFIED claim: a family that
-- could not prove it belongs to the circle gets no round 0 (docs/DECISIONS.md, 1 Dec).
-- Returns how many were alerted. The distance rounds then run exactly as before, five minutes later.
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
               round((ST_Distance(d.home_location, h.location) / 1000)::numeric, 2) AS distance_km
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
           AND ST_DWithin(d.home_location, h.location, d.max_km * 1000)
           AND donor_will_take_alert(d.user_id, r.urgency)
           AND d.user_id <> r.requester_id
           AND NOT EXISTS (SELECT 1 FROM mission am
                            WHERE am.donor_id = d.user_id
                              AND am.status NOT IN ('completed', 'cancelled', 'failed_screening'))
           AND NOT EXISTS (SELECT 1 FROM donor_alert a
                            WHERE a.request_id = r.request_id AND a.donor_id = d.user_id)
         ORDER BY ST_Distance(d.home_location, h.location)
         LIMIT p_batch
    )
    INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km)
    SELECT p_request_id, user_id, 0, distance_km FROM candidates;
    GET DIAGNOSTICS v_alerted = ROW_COUNT;

    UPDATE blood_request
       SET circle_wave_at = now(),          -- search_round counts distance rounds only, so leave it
           status = CASE WHEN status = 'open' THEN 'searching' ELSE status END
     WHERE request_id = p_request_id;
    RETURN v_alerted;
END $$;

-- ---------------------------------------------------------------
-- send_alert_wave: one round of distance alerts. Walks donors_in_ring with an
-- explicit cursor and alerts up to p_batch donors. The API calls it once on
-- approval and then again on a timer with a wider radius, until a donor
-- accepts or the last round has gone out. Needs an approved slip.
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE send_alert_wave(
    p_request_id int, p_radius_km numeric, p_batch int,
    INOUT p_round int DEFAULT NULL, INOUT p_alerted int DEFAULT 0)
LANGUAGE plpgsql AS $$
DECLARE
    v_status text;
    v_check  text;
    rec      record;
    cur CURSOR FOR SELECT * FROM donors_in_ring(p_request_id, p_radius_km);
BEGIN
    SELECT r.status, s.check_status, r.search_round + 1 INTO v_status, v_check, p_round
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

    p_alerted := 0;
    OPEN cur;
    LOOP
        EXIT WHEN p_alerted >= p_batch;
        FETCH cur INTO rec;
        EXIT WHEN NOT FOUND;
        INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km)
        VALUES (p_request_id, rec.donor_id, p_round, rec.distance_km);
        p_alerted := p_alerted + 1;
    END LOOP;
    CLOSE cur;

    UPDATE blood_request
       SET search_round = p_round, last_wave_at = now(),
           status = CASE WHEN status = 'open' THEN 'searching' ELSE status END
     WHERE request_id = p_request_id;
END $$;

-- ---------------------------------------------------------------
-- accept_request: the first donors to accept fill the bags; later ones
-- become backups. The request row is locked (FOR UPDATE), so two donors
-- pressing Accept at the same moment are handled one after the other.
-- p_result: 'accepted' or 'backup'.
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
       FOR UPDATE;                                   -- the lock: one acceptance at a time per request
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
    IF v_status IN ('closed', 'cancelled') THEN
        RAISE EXCEPTION 'request_closed: request % is %', p_request_id, v_status USING ERRCODE = 'BR006';
    END IF;

    -- The health gate lives here, not in the browser. A donor with no verdict, a verdict that is
    -- "wait" or "cannot", or an expired verdict cannot accept, whatever the page lets them press.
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
-- Accounts (24 Nov). Passwords are stored as bcrypt hashes (pgcrypto).
-- Named errors: BR013 bad_login   BR014 phone_taken
-- ---------------------------------------------------------------

-- start_session: checks the phone and password and opens a 30-day session.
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
    DELETE FROM user_session s WHERE s.user_id = v_user.user_id AND s.expires_at < now();
    RETURN QUERY
    INSERT INTO user_session (user_id) VALUES (v_user.user_id)
    RETURNING user_session.token, user_session.user_id, v_user.account_type;
END $$;

-- register_donor: a new donor account. A phone number that was only used as a guest
-- (someone who once requested blood) becomes a full account; a registered one is refused.
CREATE OR REPLACE PROCEDURE register_donor(
    p_full_name text, p_phone text, p_password text, p_blood_group text,
    p_lat double precision, p_lng double precision, p_community_id int,
    p_invite_code text DEFAULT NULL, INOUT p_user_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_type    text;
    v_inviter int;
    v_circle  int := p_community_id;
    v_exists  boolean;
BEGIN
    SELECT user_id, account_type INTO p_user_id, v_type FROM app_user WHERE phone = p_phone FOR UPDATE;
    v_exists := FOUND;                        -- FOUND is clobbered by every statement below
    IF FOUND AND v_type <> 'guest' THEN
        RAISE EXCEPTION 'phone_taken: % already has an account', p_phone USING ERRCODE = 'BR014';
    END IF;

    -- An invite code carries three things at once: the circle, who vouched, and the referral row.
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

    -- Proven membership, or none. A donor cannot join a circle by typing its name.
    IF v_circle IS NOT NULL THEN
        INSERT INTO community_member (community_id, user_id, proven_by)
        VALUES (v_circle, p_user_id, CASE WHEN p_invite_code IS NULL THEN 'email_domain' ELSE 'invite_code' END)
        ON CONFLICT DO NOTHING;
    END IF;
    IF v_inviter IS NOT NULL AND v_inviter <> p_user_id THEN
        INSERT INTO referral (invitee_id, inviter_id, community_id)
        VALUES (p_user_id, v_inviter, v_circle) ON CONFLICT DO NOTHING;
    END IF;
    -- No health verdict is written here. The questionnaire calls set_health_verdict, and until it
    -- does, accept_request refuses this donor (BR020). Nothing is assumed on their behalf.
END $$;

-- ---------------------------------------------------------------
-- escalate_overdue_approvals (24 Nov): requests the hospital has not approved or rejected in time
-- (minutes allowed depend on urgency). Each is marked once with escalated_at, so the BloodRide team
-- is alerted and the request goes to the top of their list. Returns the requests escalated now.
-- Nothing is ever approved automatically.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION escalate_overdue_approvals(
    p_emergency_min int, p_urgent_min int, p_scheduled_min int)
RETURNS TABLE (request_id int)
LANGUAGE sql AS $$
    UPDATE blood_request r
       SET escalated_at = now()
      FROM requisition_slip s
     WHERE s.slip_id = r.slip_id
       AND r.status = 'open'
       AND r.escalated_at IS NULL
       AND s.check_status IN ('needs_review', 'auto_verified')
       AND r.created_at < now() - make_interval(mins => CASE r.urgency
                                                        WHEN 'emergency' THEN p_emergency_min
                                                        WHEN 'urgent'    THEN p_urgent_min
                                                        ELSE p_scheduled_min END)
    RETURNING r.request_id
$$;

-- ---------------------------------------------------------------
-- Admin (24 Nov): staff accounts and blocking.
-- ---------------------------------------------------------------

-- create_staff: a blood-bank login for one hospital. A phone that already has an account is refused.
CREATE OR REPLACE PROCEDURE create_staff(
    p_full_name text, p_phone text, p_password text, p_hospital_id int, INOUT p_user_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM app_user WHERE phone = p_phone) THEN
        RAISE EXCEPTION 'phone_taken: % already has an account', p_phone USING ERRCODE = 'BR014';
    END IF;
    INSERT INTO app_user (full_name, phone, password_hash, account_type)
    VALUES (p_full_name, p_phone, crypt(p_password, gen_salt('bf')), 'staff')
    RETURNING user_id INTO p_user_id;
    INSERT INTO hospital_staff (user_id, hospital_id) VALUES (p_user_id, p_hospital_id);
END $$;

-- remove_staff: the person can no longer sign in. The account stays, because their past approvals
-- (requisition_slip.reviewed_by) must keep pointing at who approved.
CREATE OR REPLACE PROCEDURE remove_staff(p_user_id int)
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM hospital_staff WHERE user_id = p_user_id;
    DELETE FROM user_session WHERE user_id = p_user_id;
    UPDATE app_user SET account_type = 'guest', password_hash = NULL
     WHERE user_id = p_user_id AND account_type = 'staff';
END $$;


-- ---------------------------------------------------------------
-- Fare (phase 1, slice 4). One published rate, no surge, ever.
-- A straight line is not a road: the distance is multiplied by 1.4 and Dhaka traffic is taken at
-- 18 km/h. Phase 2 replaces this with a real route from a routing service; the procedure call and
-- the printed fare stay the same, which is the point of keeping the estimate in one function.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION quote_fare(p_km numeric, p_min int DEFAULT 0)
RETURNS int
LANGUAGE sql STABLE AS $$
    SELECT greatest(
             fr.min_fare_bdt,
             ceil(fr.base_bdt + fr.per_km_bdt * p_km + fr.per_min_bdt * coalesce(p_min, 0))::int)
      FROM fare_rate fr
     WHERE fr.effective_from <= now()
     ORDER BY fr.effective_from DESC
     LIMIT 1
$$;

CREATE OR REPLACE FUNCTION road_estimate(p_metres double precision)
RETURNS TABLE (est_km numeric, est_min int)
LANGUAGE sql IMMUTABLE AS $$
    SELECT greatest(0.1, round((p_metres * 1.4 / 1000)::numeric, 2)),   -- a donor at the hospital door
           greatest(1, ceil(p_metres * 1.4 / 1000 / 18 * 60)::int)      -- still has a short hop

$$;

-- ---------------------------------------------------------------
-- rider_candidates: riders who could take this mission now, nearest first.
-- A rider sees the area, the distance and their own plate number. Never the house, never the
-- donor's phone (docs/DECISIONS.md, 1 Dec). Rider position is their circle's location: a rider is a
-- student at a campus. Live GPS replaces that in phase 2 without changing this call.
-- One active trip per rider, guaranteed by rider_active_trip_uidx.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION rider_candidates(p_mission_id int, p_max_km numeric DEFAULT 8)
RETURNS TABLE (rider_id int, full_name text, distance_km numeric, plate_no text)
LANGUAGE sql STABLE AS $$
    SELECT r.user_id, u.full_name,
           round((ST_Distance(c.location, don.home_location) / 1000)::numeric, 2),
           r.plate_no
      FROM mission m
      JOIN donor don ON don.user_id = m.donor_id
      JOIN rider r ON r.on_duty
      JOIN app_user u ON u.user_id = r.user_id
      JOIN community c ON c.community_id = u.community_id
     WHERE m.mission_id = p_mission_id
       AND m.rider_id IS NULL
       AND m.status IN ('reserved', 'en_route')
       AND ST_DWithin(c.location, don.home_location, p_max_km * 1000)
       AND NOT EXISTS (SELECT 1 FROM mission a
                        WHERE a.rider_id = r.user_id
                          AND a.status NOT IN ('completed', 'cancelled', 'failed_screening'))
     ORDER BY ST_Distance(c.location, don.home_location)
$$;

-- ---------------------------------------------------------------
-- accept_mission: the rider's "yes". The mission row is locked, so two riders pressing accept at
-- the same moment are handled one after the other and exactly one wins (same shape as accept_request).
-- Writes leg 1 of the trip with its quoted fare and both one-time codes.
-- Named errors: BR021 mission_not_found  BR022 mission_taken  BR023 rider_not_available
--               BR024 rider_busy        BR006 request_closed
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
       FOR UPDATE;                                            -- the lock: one rider wins
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF v_rider IS NOT NULL THEN
        RAISE EXCEPTION 'mission_taken: another rider already has mission %', p_mission_id USING ERRCODE = 'BR022';
    END IF;
    IF v_status NOT IN ('reserved', 'en_route') THEN
        RAISE EXCEPTION 'request_closed: mission % is %', p_mission_id, v_status USING ERRCODE = 'BR006';
    END IF;
    -- the donor may have dropped, or the hospital cancelled, while the trip was waiting
    IF EXISTS (SELECT 1 FROM mission m JOIN blood_request r USING (request_id)
                WHERE m.mission_id = p_mission_id AND r.status IN ('cancelled', 'closed')) THEN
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

    SELECT ST_Distance(d.home_location, h.location), fr.rate_id
      INTO v_metres, v_rate
      FROM mission m
      JOIN donor d ON d.user_id = m.donor_id
      JOIN blood_request r ON r.request_id = m.request_id
      JOIN hospital h ON h.hospital_id = r.hospital_id
      CROSS JOIN LATERAL (SELECT rate_id FROM fare_rate ORDER BY effective_from DESC LIMIT 1) fr
     WHERE m.mission_id = p_mission_id;

    SELECT est_km, est_min INTO p_est_km, v_min FROM road_estimate(v_metres);
    p_fare_bdt   := quote_fare(p_est_km, v_min);
    p_pickup_code  := lpad((floor(random() * 10000))::int::text, 4, '0');
    p_dropoff_code := lpad((floor(random() * 10000))::int::text, 4, '0');
    p_arrival_code := lpad((floor(random() * 10000))::int::text, 4, '0');

    INSERT INTO trip (mission_id, leg_no, rate_id, direction, est_km, est_min, quoted_fare_bdt)
    VALUES (p_mission_id, 1, v_rate, 'to_hospital', p_est_km, v_min, p_fare_bdt);

    UPDATE mission
       SET rider_id = p_rider_id, status = 'en_route', travel_mode = 'escorted',
           pickup_code = p_pickup_code, dropoff_code = p_dropoff_code,
           arrival_code = p_arrival_code
     WHERE mission_id = p_mission_id;
END $$;

-- ---------------------------------------------------------------
-- Feedback (phase 1, slice 2): masked contact. Short messages tied to one request, closed when the
-- request closes. No phone number is ever sent, stored or shown (docs/DECISIONS.md, 1 Dec).
-- Named errors: BR025 not_on_request
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE send_message(
    p_request_id int, p_from_user int, p_body text, INOUT p_message_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status text;
    v_ok     boolean;
BEGIN
    SELECT status INTO v_status FROM blood_request WHERE request_id = p_request_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'request_not_found: %', p_request_id USING ERRCODE = 'BR003';
    END IF;
    IF v_status IN ('closed', 'cancelled') THEN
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
    INSERT INTO message (request_id, from_user_id, body)
    VALUES (p_request_id, p_from_user, btrim(p_body))
    RETURNING message_id INTO p_message_id;
END $$;

-- ---------------------------------------------------------------
-- The counter, the rest, and the way home (phase 1, slice 5).
-- Named errors: BR030 rest_not_over  BR031 wrong_stage  BR032 code_mismatch
--               BR033 checklist_missing  BR034 not_your_mission
-- ---------------------------------------------------------------

-- rider_checklist: the two things a rider must have before a donor gets on the bike.
-- Borrowed from the complaint Pathao keeps in its own FAQ: a rider who arrives without a spare helmet.
CREATE OR REPLACE PROCEDURE rider_checklist(
    p_mission_id int, p_rider_id int, p_helmet boolean, p_phone_charged boolean,
    INOUT p_ok boolean DEFAULT NULL)
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM mission WHERE mission_id = p_mission_id AND rider_id = p_rider_id) THEN
        RAISE EXCEPTION 'not_your_mission: % is not rider %''s', p_mission_id, p_rider_id USING ERRCODE = 'BR034';
    END IF;
    UPDATE mission
       SET checklist_at = CASE WHEN p_helmet AND p_phone_charged THEN now() ELSE NULL END
     WHERE mission_id = p_mission_id;
    p_ok := p_helmet AND p_phone_charged;
END $$;

-- confirm_pickup: the donor reads four digits out loud. The mission does NOT jump to the hospital:
-- getting on the bike is not arriving. Staff at the counter confirm the arrival (arrival_at_counter).
CREATE OR REPLACE PROCEDURE confirm_pickup(p_mission_id int, p_rider_id int, p_code text,
                                           INOUT p_pickup_at timestamptz DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status text;
BEGIN
    SELECT status INTO v_status FROM mission WHERE mission_id = p_mission_id AND rider_id = p_rider_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'not_your_mission: % is not rider %''s', p_mission_id, p_rider_id USING ERRCODE = 'BR034';
    END IF;
    IF v_status <> 'en_route' THEN
        RAISE EXCEPTION 'wrong_stage: mission % is %', p_mission_id, v_status USING ERRCODE = 'BR031';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM mission WHERE mission_id = p_mission_id AND pickup_code = btrim(p_code)) THEN
        RAISE EXCEPTION 'code_mismatch: that is not the pickup code' USING ERRCODE = 'BR032';
    END IF;
    IF (SELECT checklist_at FROM mission WHERE mission_id = p_mission_id) IS NULL THEN
        RAISE EXCEPTION 'checklist_missing: tick the spare helmet and the charged phone first'
              USING ERRCODE = 'BR033';
    END IF;
    UPDATE mission SET pickup_at = now() WHERE mission_id = p_mission_id
    RETURNING pickup_at INTO p_pickup_at;
END $$;

-- arrival_at_counter: blood bank staff type the code the donor shows on their phone.
-- This is the only way a mission becomes at_hospital.
CREATE OR REPLACE PROCEDURE arrival_at_counter(p_mission_id int, p_staff_id int, p_code text,
                                               INOUT p_status text DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status text;
    v_hospital int;
BEGIN
    SELECT m.status, r.hospital_id INTO v_status, v_hospital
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
    IF v_status <> 'en_route' THEN
        RAISE EXCEPTION 'wrong_stage: mission % is %', p_mission_id, v_status USING ERRCODE = 'BR031';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM mission WHERE mission_id = p_mission_id AND arrival_code = btrim(p_code)) THEN
        RAISE EXCEPTION 'code_mismatch: that is not the arrival code on the donor''s phone'
              USING ERRCODE = 'BR032';
    END IF;
    UPDATE mission SET status = 'at_hospital' WHERE mission_id = p_mission_id
    RETURNING status INTO p_status;
END $$;

-- record_outcome: the three buttons. No reason is ever typed, and no disease is ever named.
--   donated       -> a donation row, the 20-minute rest starts
--   not_today     -> cancelled, the donor can try another day
--   cannot_accept -> failed_screening, and the donor stops receiving alerts for now
CREATE OR REPLACE PROCEDURE record_outcome(
    p_mission_id int, p_staff_id int, p_outcome text,
    INOUT p_status text DEFAULT NULL, INOUT p_donation_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status text;
    v_donor  int;
    v_hospital int;
BEGIN
    IF p_outcome NOT IN ('donated', 'not_today', 'cannot_accept') THEN
        RAISE EXCEPTION 'bad_outcome: % (donated, not_today, cannot_accept)', p_outcome USING ERRCODE = 'BR031';
    END IF;
    SELECT m.status, m.donor_id, r.hospital_id INTO v_status, v_donor, v_hospital
      FROM mission m JOIN blood_request r USING (request_id)
     WHERE m.mission_id = p_mission_id
       FOR UPDATE OF m;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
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
    ELSIF p_outcome = 'not_today' THEN
        UPDATE mission SET status = 'cancelled' WHERE mission_id = p_mission_id RETURNING status INTO p_status;
    ELSE
        UPDATE mission SET status = 'failed_screening' WHERE mission_id = p_mission_id RETURNING status INTO p_status;
        UPDATE donor SET is_available = false WHERE user_id = v_donor;   -- no more alerts for now
    END IF;
END $$;

-- unlock_return: the way home. Locked for rest_minutes after the bag was taken, and the database
-- says no. Writes leg 2 of the trip with its own quoted fare, so the rider is paid for both legs.
CREATE OR REPLACE PROCEDURE unlock_return(p_mission_id int,
    INOUT p_status text DEFAULT NULL, INOUT p_fare_bdt int DEFAULT NULL,
    INOUT p_minutes_left int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status  text;
    v_donated timestamptz;
    v_rest    int;
    v_metres  double precision;
    v_km      numeric;
    v_min     int;
    v_rate    int;
BEGIN
    SELECT status, donated_at, rest_minutes INTO v_status, v_donated, v_rest
      FROM mission WHERE mission_id = p_mission_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF v_status NOT IN ('resting', 'returning') THEN
        RAISE EXCEPTION 'wrong_stage: mission % is %', p_mission_id, v_status USING ERRCODE = 'BR031';
    END IF;
    IF v_status = 'returning' THEN                        -- pressing it twice changes nothing
        SELECT quoted_fare_bdt INTO p_fare_bdt FROM trip WHERE mission_id = p_mission_id AND leg_no = 2;
        p_status := 'returning';
        p_minutes_left := 0;
        RETURN;
    END IF;
    p_minutes_left := greatest(0, ceil(extract(epoch FROM (v_donated + make_interval(mins => v_rest) - now())) / 60)::int);
    IF p_minutes_left > 0 THEN
        RAISE EXCEPTION 'rest_not_over: % minutes of rest left', p_minutes_left USING ERRCODE = 'BR030';
    END IF;

    SELECT ST_Distance(d.home_location, h.location), fr.rate_id INTO v_metres, v_rate
      FROM mission m JOIN donor d ON d.user_id = m.donor_id
      JOIN blood_request r USING (request_id) JOIN hospital h USING (hospital_id)
      CROSS JOIN LATERAL (SELECT rate_id FROM fare_rate ORDER BY effective_from DESC LIMIT 1) fr
     WHERE m.mission_id = p_mission_id;
    SELECT est_km, est_min INTO v_km, v_min FROM road_estimate(v_metres);
    p_fare_bdt := quote_fare(v_km, v_min);
    INSERT INTO trip (mission_id, leg_no, rate_id, direction, est_km, est_min, quoted_fare_bdt)
    VALUES (p_mission_id, 2, v_rate, 'return', v_km, v_min, p_fare_bdt)
    ON CONFLICT (mission_id, leg_no) DO NOTHING;
    UPDATE mission SET status = 'returning' WHERE mission_id = p_mission_id RETURNING status INTO p_status;
END $$;

-- book_car: nobody took the trip in five minutes, so the team pays for a car instead.
-- The mission keeps travel_mode 'self' (there is no rider to escort), and the fare is still recorded.
CREATE OR REPLACE PROCEDURE book_car(p_mission_id int, p_ops_id int,
                                     INOUT p_car_booked_at timestamptz DEFAULT NULL)
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM app_user WHERE user_id = p_ops_id AND account_type IN ('admin', 'staff')) THEN
        RAISE EXCEPTION 'not_ops: user % may not book a car', p_ops_id USING ERRCODE = 'BR035';
    END IF;
    -- a second press would book and pay for a second car, so the row is only touched once
    UPDATE mission SET car_booked_at = now()
     WHERE mission_id = p_mission_id AND rider_id IS NULL AND car_booked_at IS NULL
       AND status IN ('reserved', 'en_route')
    RETURNING car_booked_at INTO p_car_booked_at;
    IF p_car_booked_at IS NULL THEN
        RAISE EXCEPTION 'wrong_stage: mission % already has a rider, or is not waiting', p_mission_id
              USING ERRCODE = 'BR031';
    END IF;
END $$;

-- record_check_in: the next-day question. One word, and a note if they want to say more.
CREATE OR REPLACE PROCEDURE record_check_in(p_donation_id int, p_donor_id int, p_feeling text,
                                            p_note text DEFAULT NULL,
                                            INOUT p_check_in_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM donation WHERE donation_id = p_donation_id AND donor_id = p_donor_id) THEN
        RAISE EXCEPTION 'not_your_donation: % is not donor %''s', p_donation_id, p_donor_id USING ERRCODE = 'BR034';
    END IF;
    INSERT INTO check_in (donation_id, feeling, note)
    VALUES (p_donation_id, p_feeling, nullif(btrim(coalesce(p_note, '')), ''))
    ON CONFLICT (donation_id) DO UPDATE SET feeling = excluded.feeling, note = excluded.note, created_at = now()
    RETURNING check_in_id INTO p_check_in_id;
END $$;

-- ---------------------------------------------------------------
-- Reporting and the call relay (phase 1, slice 2).
-- Named errors: BR037 not_on_request   BR026 already_reported
-- ---------------------------------------------------------------

-- report_user: one press from a donor or a family member. Two different people reporting the same
-- account blocks it; one report is recorded and nothing else. No reason is ever shown to the
-- reported person, and the ops desk sees the pair.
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
    -- both people have to be part of this request: a donor on it, its requester, or its rider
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
        p_blocked := true;
    ELSE
        p_blocked := false;
    END IF;
END $$;

-- request_call: one press asks the ops desk to phone. The queue carries both numbers, which is the
-- only place in the system where the two sides are ever joined for a human to read.
CREATE OR REPLACE PROCEDURE request_call(
    p_request_id int, p_from_user int, p_note text DEFAULT NULL,
    INOUT p_relay_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_ok boolean;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM blood_request r WHERE r.request_id = p_request_id AND r.requester_id = p_from_user
        UNION ALL
        -- any donor who was alerted may ask: someone deciding whether to say yes has questions,
        -- and a phone call is the only channel that carries no number to either side
        SELECT 1 FROM donor_alert a WHERE a.request_id = p_request_id AND a.donor_id = p_from_user
    ) INTO v_ok;
    IF NOT v_ok THEN
        RAISE EXCEPTION 'not_on_request: user % cannot ask for a call on request %', p_from_user, p_request_id
              USING ERRCODE = 'BR037';
    END IF;
    INSERT INTO relay_call (request_id, from_user_id, note)
    VALUES (p_request_id, p_from_user, nullif(btrim(coalesce(p_note, '')), ''))
    RETURNING relay_id INTO p_relay_id;
END $$;

-- close_relay: the ops desk made the call.
CREATE OR REPLACE PROCEDURE close_relay(p_relay_id int, p_ops_id int)
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE relay_call SET done_at = now(), done_by = p_ops_id
     WHERE relay_id = p_relay_id AND done_at IS NULL;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'relay_closed: % is already done or does not exist', p_relay_id USING ERRCODE = 'BR036';
    END IF;
END $$;

-- ---------------------------------------------------------------
-- Live position (phase 1, slice 4). The rider's phone reports where it is while a trip is open, and
-- only then: a rider who is not on a trip is not tracked. The family sees a dot; the app never sees
-- the donor's exact position in return.
-- Named errors: BR038 not_on_a_trip
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE set_rider_location(
    p_rider_id int, p_lat double precision, p_lng double precision,
    INOUT p_at timestamptz DEFAULT NULL)
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM mission m
         WHERE m.rider_id = p_rider_id
           AND m.status IN ('en_route', 'at_hospital', 'resting', 'returning')
    ) THEN
        RAISE EXCEPTION 'not_on_a_trip: rider % has no open trip to track', p_rider_id USING ERRCODE = 'BR038';
    END IF;
    UPDATE rider
       SET last_location = ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
           location_at = now()
     WHERE user_id = p_rider_id
    RETURNING location_at INTO p_at;
END $$;
