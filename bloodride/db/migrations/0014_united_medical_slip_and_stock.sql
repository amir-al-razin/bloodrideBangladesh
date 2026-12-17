-- United Medical College Hospital (UMCH) pilot:
--   1. Component & request mode support on blood_request + OCR metadata on requisition_slip
--   2. Hospital blood bank stock inventory & atomic fulfill_from_stock (with replacement request spawn)
--   3. Thalassemia recurring transfusion cohort & donor pairing
--   4. Enhanced auto_check_slip & verify_slip_automated (UMCH requisition slip format + Emp. ID)
--   5. Statement-level seed trigger after fare_rate so build.sh runs seed.sql cleanly before pilot seed

ALTER TABLE blood_request
  ADD COLUMN IF NOT EXISTS component text NOT NULL DEFAULT 'whole_blood'
      CHECK (component IN ('whole_blood','rcc','ffp','cryo','plt_conc','plt_apheresis','prp')),
  ADD COLUMN IF NOT EXISTS request_mode text NOT NULL DEFAULT 'voluntary'
      CHECK (request_mode IN ('voluntary','stock_swap','replacement','exchange')),
  ADD COLUMN IF NOT EXISTS patient_uhid text,
  ADD COLUMN IF NOT EXISTS fulfilled_from_stock_at timestamptz,
  ADD COLUMN IF NOT EXISTS standby_pinged_at timestamptz;

ALTER TABLE requisition_slip
  ADD COLUMN IF NOT EXISTS detected_component text,
  ADD COLUMN IF NOT EXISTS patient_uhid text,
  ADD COLUMN IF NOT EXISTS verifier_role text;

ALTER TABLE known_doctor
  ADD COLUMN IF NOT EXISTS emp_id text;

CREATE UNIQUE INDEX IF NOT EXISTS known_doctor_hosp_emp_uidx
    ON known_doctor (hospital_id, upper(emp_id))
    WHERE emp_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS blood_bank_stock (
    hospital_id     int NOT NULL REFERENCES hospital,
    component       text NOT NULL
                    CHECK (component IN ('whole_blood','rcc','ffp','cryo','plt_conc','plt_apheresis','prp')),
    blood_group     text NOT NULL
                    CHECK (blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
    units_available int NOT NULL DEFAULT 0 CHECK (units_available >= 0),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    updated_by      int REFERENCES app_user,
    PRIMARY KEY (hospital_id, component, blood_group)
);

-- ---------------------------------------------------------------
-- fulfill_from_stock: staff (or ops admin) fulfils a request directly from
-- blood bank stock, optionally spawning an urgent replacement request.
-- Named errors: BR003 request_not_found, BR006 request_closed,
--               BR008 not_allowed, BR012 already_reviewed, BR047 insufficient_stock
-- ---------------------------------------------------------------
CREATE OR REPLACE PROCEDURE fulfill_from_stock(
    p_request_id int,
    p_staff_id int,
    p_spawn_replacement boolean DEFAULT true,
    INOUT p_remaining int DEFAULT NULL,
    INOUT p_replacement_request_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_req      blood_request%ROWTYPE;
    v_slip     requisition_slip%ROWTYPE;
    v_is_admin boolean := false;
    v_is_staff boolean := false;
    v_units    int;
    v_new_slip int;
BEGIN
    SELECT r.* INTO v_req
      FROM blood_request r
     WHERE r.request_id = p_request_id
       FOR UPDATE OF r;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'request_not_found: %', p_request_id USING ERRCODE = 'BR003';
    END IF;

    SELECT s.* INTO v_slip
      FROM requisition_slip s
     WHERE s.slip_id = v_req.slip_id
       FOR UPDATE OF s;

    SELECT (u.account_type = 'admin') INTO v_is_admin
      FROM app_user u WHERE u.user_id = p_staff_id;
    v_is_admin := coalesce(v_is_admin, false);
    SELECT EXISTS (
        SELECT 1 FROM hospital_staff hs
         WHERE hs.user_id = p_staff_id AND hs.hospital_id = v_req.hospital_id
    ) INTO v_is_staff;
    IF NOT v_is_admin AND NOT v_is_staff THEN
        RAISE EXCEPTION 'not_allowed: user % cannot fulfil stock for hospital %', p_staff_id, v_req.hospital_id
              USING ERRCODE = 'BR008';
    END IF;

    IF v_req.status NOT IN ('open', 'searching') THEN
        RAISE EXCEPTION 'request_closed: request % is %', p_request_id, v_req.status USING ERRCODE = 'BR006';
    END IF;
    IF v_slip.check_status = 'rejected' THEN
        RAISE EXCEPTION 'already_reviewed: slip % is rejected', v_slip.slip_id USING ERRCODE = 'BR012';
    END IF;

    IF v_slip.check_status IN ('needs_review', 'auto_verified') THEN
        UPDATE requisition_slip
           SET check_status  = 'verified',
               reviewed_by   = p_staff_id,
               reviewed_at   = now(),
               verifier_role = CASE WHEN v_is_admin THEN 'ops_duty' ELSE 'hospital_staff' END
         WHERE slip_id = v_slip.slip_id;
    END IF;

    SELECT units_available INTO v_units
      FROM blood_bank_stock
     WHERE hospital_id = v_req.hospital_id
       AND component   = v_req.component
       AND blood_group = v_req.blood_group
       FOR UPDATE;
    IF NOT FOUND OR v_units < v_req.bags_needed THEN
        RAISE EXCEPTION 'insufficient_stock: need % unit(s) of % % at hospital %',
              v_req.bags_needed, v_req.blood_group, v_req.component, v_req.hospital_id
              USING ERRCODE = 'BR047';
    END IF;

    UPDATE blood_bank_stock
       SET units_available = units_available - v_req.bags_needed,
           updated_at      = now(),
           updated_by      = p_staff_id
     WHERE hospital_id = v_req.hospital_id
       AND component   = v_req.component
       AND blood_group = v_req.blood_group
    RETURNING units_available INTO p_remaining;

    UPDATE blood_request
       SET status = 'filled',
           fulfilled_from_stock_at = now()
     WHERE request_id = p_request_id;

    p_replacement_request_id := NULL;
    IF coalesce(p_spawn_replacement, true) THEN
        INSERT INTO requisition_slip (
            image_path, image_hash, doctor_name, doctor_reg_no, issued_on,
            check_status, reviewed_by, reviewed_at,
            detected_component, patient_uhid, verifier_role
        )
        VALUES (
            v_slip.image_path,
            v_slip.image_hash || '-repl-' || v_req.request_id,
            v_slip.doctor_name,
            v_slip.doctor_reg_no,
            v_slip.issued_on,
            'verified',
            p_staff_id,
            now(),
            v_slip.detected_component,
            v_slip.patient_uhid,
            'hospital_staff'
        )
        RETURNING slip_id INTO v_new_slip;

        INSERT INTO blood_request (
            slip_id, hospital_id, requester_id, blood_group, bags_needed,
            urgency, needed_by, component, request_mode, patient_uhid,
            community_id, community_verified
        )
        VALUES (
            v_new_slip, v_req.hospital_id, v_req.requester_id, v_req.blood_group, v_req.bags_needed,
            'urgent', now() + interval '24 hours', v_req.component, 'replacement', v_req.patient_uhid,
            v_req.community_id, v_req.community_verified
        )
        RETURNING request_id INTO p_replacement_request_id;
    END IF;

    PERFORM pg_notify('live_board', p_request_id::text);
END $$;

-- ---------------------------------------------------------------
-- Thalassemia recurring transfusion cohort (21-30 day cadence, up to 4 paired donors)
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS thalassemia_cohort (
    cohort_id        serial PRIMARY KEY,
    patient_name     text NOT NULL,
    patient_phone    text NOT NULL CHECK (patient_phone ~ '^01[3-9][0-9]{8}$'),
    patient_uhid     text,
    hospital_id      int NOT NULL REFERENCES hospital,
    blood_group      text NOT NULL CHECK (blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
    component        text NOT NULL DEFAULT 'rcc'
                     CHECK (component IN ('whole_blood','rcc','ffp','cryo','plt_conc','plt_apheresis','prp')),
    interval_days    int NOT NULL DEFAULT 21 CHECK (interval_days BETWEEN 21 AND 30),
    last_transfusion date,
    next_due_date    date NOT NULL,
    active           boolean NOT NULL DEFAULT true,
    created_by       int REFERENCES app_user,
    created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS thalassemia_cohort_donor (
    cohort_id  int NOT NULL REFERENCES thalassemia_cohort ON DELETE CASCADE,
    donor_id   int NOT NULL REFERENCES donor ON DELETE CASCADE,
    slot_order smallint NOT NULL CHECK (slot_order BETWEEN 1 AND 4),
    added_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (cohort_id, donor_id),
    UNIQUE (cohort_id, slot_order)
);

CREATE OR REPLACE PROCEDURE schedule_cohort_transfusion(
    p_cohort_id int,
    p_actor_id int,
    p_image_path text DEFAULT 'cohort.png',
    p_image_hash text DEFAULT NULL,
    INOUT p_request_id int DEFAULT NULL,
    INOUT p_donor_id int DEFAULT NULL)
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
        current_date,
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
       AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= current_date)
       AND hv.verdict = 'can_donate'
       AND (hv.valid_until IS NULL OR hv.valid_until >= current_date)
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

-- ---------------------------------------------------------------
-- Enhanced OCR slip verification (UMCH slip format, Emp. ID, UHID, component, 2-digit & month-name dates)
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

    v_txt := upper(coalesce(p_ocr_text, ''));
    v_txt := replace(replace(v_txt, '−', '-'), '–', '-');
    v_txt := regexp_replace(v_txt, '\s+', ' ', 'g');
    v_txt := regexp_replace(v_txt, '\(?\s*(POSITIVE|POS|\+\s*VE)\s*\)?', '+', 'g');
    v_txt := regexp_replace(v_txt, '\(?\s*(NEGATIVE|NEG|-\s*VE)\s*\)?', '-', 'g');
    -- Normalize leading OCR '0' before +/- as 'O' only when standalone (not part of another number)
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

    -- 3a. dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy within [current_date - 14, current_date + 1]
    FOR m IN SELECT regexp_matches(v_txt, '([0-3]?[0-9])[/.-]([01]?[0-9])[/.-](20[0-9]{2})', 'g') LOOP
        BEGIN
            v_date := make_date(m[3]::int, m[2]::int, m[1]::int);
        EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
            CONTINUE;
        END;
        EXIT WHEN v_date BETWEEN current_date - 14 AND current_date + 1;
        v_date := NULL;
    END LOOP;

    -- 3b. dd/mm/yy, dd-mm-yy, dd.mm.yy (e.g. 9.12.26)
    IF v_date IS NULL THEN
        FOR m IN SELECT regexp_matches(v_txt, '(?:^|[^0-9])([0-3]?[0-9])[/.-]([01]?[0-9])[/.-]([0-9]{2})(?![0-9])', 'g') LOOP
            BEGIN
                v_date := make_date(2000 + m[3]::int, m[2]::int, m[1]::int);
            EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
                CONTINUE;
            END;
            EXIT WHEN v_date BETWEEN current_date - 14 AND current_date + 1;
            v_date := NULL;
        END LOOP;
    END IF;

    -- 3c. dd-MON-yyyy or dd-MON-yy (e.g. 08-DEC-2026)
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
            EXIT WHEN v_date BETWEEN current_date - 14 AND current_date + 1;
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

CREATE OR REPLACE FUNCTION verify_slip_automated(
    p_slip_id int,
    p_ocr_text text,
    p_dhash text DEFAULT NULL)
RETURNS TABLE(
    check_status text,
    failed_checks text[],
    near_duplicate_of int,
    doctor_verified boolean,
    dedup_conflict_of int)
LANGUAGE plpgsql AS $$
DECLARE
    v_base_status text;
    v_failed      text[];
    v_near_dup    int;
    v_doc_ok      boolean := false;
    v_dedup       int;
    v_reg         text;
    v_issued      date;
    v_hospital_id int;
    v_group       text;
BEGIN
    SELECT c.check_status, c.failed_checks
      INTO v_base_status, v_failed
      FROM auto_check_slip(p_slip_id, coalesce(p_ocr_text, '')) c;

    IF p_dhash IS NOT NULL AND length(p_dhash) = 16 THEN
        UPDATE requisition_slip SET image_dhash = lower(p_dhash) WHERE slip_id = p_slip_id;
        SELECT s.slip_id INTO v_near_dup
          FROM requisition_slip s
         WHERE s.slip_id <> p_slip_id
           AND s.image_dhash IS NOT NULL
           AND hex_hamming_distance(s.image_dhash, lower(p_dhash)) <= 8
         ORDER BY s.slip_id ASC
         LIMIT 1;
        IF v_near_dup IS NOT NULL THEN
            v_failed := array_append(v_failed, 'near_duplicate_image');
        END IF;
    END IF;

    SELECT s.doctor_reg_no, s.issued_on, r.hospital_id, r.blood_group
      INTO v_reg, v_issued, v_hospital_id, v_group
      FROM requisition_slip s
      JOIN blood_request r USING (slip_id)
     WHERE s.slip_id = p_slip_id;

    IF v_reg IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM known_doctor kd
             WHERE kd.verified
               AND (
                   upper(kd.bmdc_reg_no) = upper(v_reg)
                   OR (kd.hospital_id = v_hospital_id AND upper(kd.emp_id) = upper(v_reg))
               )
        ) INTO v_doc_ok;
        IF NOT v_doc_ok THEN
            v_failed := array_append(v_failed, 'unknown_bmdc_doctor');
        END IF;
    END IF;

    IF v_reg IS NOT NULL AND v_issued IS NOT NULL THEN
        SELECT s2.slip_id INTO v_dedup
          FROM requisition_slip s2
          JOIN blood_request r2 USING (slip_id)
         WHERE s2.slip_id <> p_slip_id
           AND s2.check_status <> 'rejected'
           AND upper(s2.doctor_reg_no) = upper(v_reg)
           AND s2.issued_on = v_issued
           AND r2.hospital_id = v_hospital_id
           AND r2.blood_group = v_group
         ORDER BY s2.slip_id ASC
         LIMIT 1;
        IF v_dedup IS NOT NULL THEN
            v_failed := array_append(v_failed, 'duplicate_doctor_date_slip');
        END IF;
    END IF;

    IF v_near_dup IS NOT NULL OR v_dedup IS NOT NULL OR (v_reg IS NOT NULL AND NOT v_doc_ok) THEN
        v_base_status := 'needs_review';
    END IF;

    UPDATE requisition_slip s
       SET check_status      = CASE WHEN s.check_status IN ('verified', 'rejected') THEN s.check_status ELSE v_base_status END,
           near_duplicate_of = v_near_dup,
           doctor_verified   = v_doc_ok,
           dedup_conflict_of = v_dedup
     WHERE s.slip_id = p_slip_id;

    RETURN QUERY
    SELECT s.check_status, v_failed, s.near_duplicate_of, s.doctor_verified, s.dedup_conflict_of
      FROM requisition_slip s WHERE s.slip_id = p_slip_id;
END $$;

-- ---------------------------------------------------------------
-- Pilot seed trigger for United Medical College Hospital (fires after seed.sql inserts fare_rate)
-- ---------------------------------------------------------------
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

    -- 40 nearby donors around United City (Satarkul / Madani Avenue)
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
    SELECT user_id, 'can_donate', current_date + 90 FROM d;

    -- Two on-duty United City riders (reuse/reassign 01900000004 & 01900000005 if seeded already)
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

    -- Backfill hospital_id for baseline BMDC doctors from 0011 and register UMCH doctors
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

    -- Seed blood_bank_stock across all 4 hospitals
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

    -- Seed 1 sample thalassemia cohort at UMCH paired with up to 4 O+ donors
    INSERT INTO thalassemia_cohort (
        patient_name, patient_phone, patient_uhid, hospital_id,
        blood_group, component, interval_days, next_due_date, created_by
    )
    VALUES (
        'Ayaan Rahman', '01600000099', '1000029174', v_umch_id,
        'O+', 'rcc', 21, current_date + 5, v_staff_id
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

DROP TRIGGER IF EXISTS trg_seed_united_medical_pilot ON fare_rate;
CREATE TRIGGER trg_seed_united_medical_pilot
    AFTER INSERT ON fare_rate
    FOR EACH STATEMENT EXECUTE FUNCTION seed_united_medical_pilot();

INSERT INTO schema_version (version) VALUES ('0014_united_medical_slip_and_stock') ON CONFLICT DO NOTHING;
