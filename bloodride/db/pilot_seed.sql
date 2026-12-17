-- The minimal pilot database: exactly ONE affiliated hospital, ONE verified donor, ONE vetted rider.
--
-- Why this file exists: seed.sql is a demo, and a demo needs 3,000 donors so the reports have
-- something to read. A pilot needs the opposite: a database a hospital coordinator can look at
-- without wondering which of 3,042 rows is the real one. This file is only ever run on a database
-- built with `--no-seed` and migrations 0001-0016 (scripts/seed_pilot.sh does exactly that).
--
-- What it seeds:
--   United Medical College Hospital (UMCH), United City, Madani Avenue, Satarkul  23.7979, 90.4470
--   its known doctors, its blood bank stock, one circle with a family and a member code
--   1 hospital staff, 1 circle leader, 1 ops admin, 1 O+ verified donor 0.4 km away,
--   1 on-duty vetted rider 0.5 km away, a fare rate and the health questionnaire
--
-- The rules that make the app work (90-day wait, health gate, one mission per donor, the 20-minute
-- rest) live in the database and are untouched here: this file only inserts rows.
--
-- Values come from psql variables so no phone number or password is hard-coded:
--   -v pilot_password=... -v donor_phone=... -v rider_phone=... -v staff_phone=...
--   -v leader_phone=... -v ops_phone=... -v must_change=false
-- psql does not substitute variables inside dollar-quoted function bodies, so the values enter
-- through session settings (bloodride.pilot_*) and are read with current_setting() below.

BEGIN;

-- 0014 installs an AFTER INSERT statement trigger on fare_rate that seeds a 40-donor United City
-- demo. A pilot has exactly one donor, so that trigger is off for this one statement and back on
-- immediately. The transaction means a failure cannot leave the trigger disabled.
ALTER TABLE fare_rate DISABLE TRIGGER trg_seed_united_medical_pilot;
INSERT INTO fare_rate (base_bdt, per_km_bdt, per_min_bdt, min_fare_bdt, effective_from)
VALUES (25, 15, 0.50, 50, '2026-11-01')
ON CONFLICT (effective_from) DO NOTHING;
ALTER TABLE fare_rate ENABLE TRIGGER trg_seed_united_medical_pilot;

-- The health questionnaire. The verdict is what is stored; these are only the questions the donor
-- (or the blood bank's doctor) answers in the app.
INSERT INTO health_question (q_key, question, block_days, sort) VALUES
  ('too_young_or_light', 'Are you under 18 or over 60, or under 45 kg?', NULL, 1),
  ('fever_2w',           'Fever, cold or antibiotics in the last 2 weeks?', 14, 2),
  ('tattoo_6m',          'Tattoo, piercing, surgery or transfusion in the last 6 months?', 180, 3),
  ('ever_hiv',           'Ever told you have HIV, hepatitis B or C, a blood disorder, heart disease or cancer?', NULL, 4),
  ('injected_drugs',     'Ever injected drugs?', NULL, 5)
ON CONFLICT (q_key) DO NOTHING;

-- values for the DO block below
SET LOCAL bloodride.pilot_password    = :'pilot_password';
SET LOCAL bloodride.pilot_donor_phone = :'donor_phone';
SET LOCAL bloodride.pilot_rider_phone = :'rider_phone';
SET LOCAL bloodride.pilot_staff_phone = :'staff_phone';
SET LOCAL bloodride.pilot_leader_phone = :'leader_phone';
SET LOCAL bloodride.pilot_ops_phone   = :'ops_phone';
SET LOCAL bloodride.pilot_must_change = :'must_change';

DO $$
DECLARE
    v_pw        text := current_setting('bloodride.pilot_password');
    v_donor_ph  text := current_setting('bloodride.pilot_donor_phone');
    v_rider_ph  text := current_setting('bloodride.pilot_rider_phone');
    v_staff_ph  text := current_setting('bloodride.pilot_staff_phone');
    v_leader_ph text := current_setting('bloodride.pilot_leader_phone');
    v_ops_ph    text := current_setting('bloodride.pilot_ops_phone');
    v_change    boolean := current_setting('bloodride.pilot_must_change')::boolean;

    v_hospital  int;
    v_circle    int;
    v_staff     int;
    v_leader    int;
    v_ops       int;
    v_donor     int;
    v_rider     int;
    v_loc       geography;
BEGIN
    -- Re-runnable: if the pilot donor is already here, this database has been seeded before.
    IF EXISTS (SELECT 1 FROM app_user WHERE phone = v_donor_ph) THEN
        RAISE NOTICE 'pilot seed already present (donor %): nothing to do', v_donor_ph;
        RETURN;
    END IF;

    -- ------------------------------------------------------------ the one hospital
    SELECT hospital_id INTO v_hospital
      FROM hospital WHERE name = 'United Medical College Hospital';
    IF v_hospital IS NULL THEN
        INSERT INTO hospital (name, address, location)
        VALUES ('United Medical College Hospital',
                'United City, Madani Avenue, Satarkul, Dhaka 1212',
                ST_SetSRID(ST_MakePoint(90.4470, 23.7979), 4326)::geography)
        RETURNING hospital_id INTO v_hospital;
    END IF;
    SELECT location INTO v_loc FROM hospital WHERE hospital_id = v_hospital;

    -- the two doctors whose slips UMCH actually issues (Emp. ID is what the OCR looks for)
    INSERT INTO known_doctor (bmdc_reg_no, full_name, hospital_id, department, verified, emp_id)
    VALUES ('UMCH-6158', 'Dr. Shuchi', v_hospital, 'Paediatrics', true, '6158')
    ON CONFLICT (bmdc_reg_no) DO UPDATE
       SET hospital_id = EXCLUDED.hospital_id, emp_id = EXCLUDED.emp_id, verified = true;

    INSERT INTO known_doctor (bmdc_reg_no, full_name, hospital_id, department, verified, emp_id)
    VALUES ('A-71204', 'Dr. Mohammad Abdur Rahman', v_hospital, 'Paediatrics', true, '6101')
    ON CONFLICT (bmdc_reg_no) DO UPDATE
       SET hospital_id = EXCLUDED.hospital_id, emp_id = EXCLUDED.emp_id, verified = true;

    -- ------------------------------------------------------------ blood bank stock
    INSERT INTO blood_bank_stock (hospital_id, component, blood_group, units_available)
    SELECT v_hospital, c.comp, g.bg,
           CASE
               WHEN c.comp = 'whole_blood' AND g.bg = 'O+' THEN 6
               WHEN c.comp = 'whole_blood' AND g.bg IN ('B+', 'A+', 'AB+') THEN 4
               WHEN c.comp = 'rcc' AND g.bg = 'O+' THEN 4
               WHEN c.comp = 'rcc' AND g.bg IN ('B+', 'A+') THEN 3
               WHEN c.comp = 'plt_apheresis' AND g.bg = 'O+' THEN 2
               WHEN c.comp = 'ffp' AND g.bg = 'O+' THEN 2
               ELSE 1
           END
      FROM (VALUES ('whole_blood'), ('rcc'), ('plt_apheresis'), ('ffp')) AS c(comp)
      CROSS JOIN (VALUES ('O+'), ('B+'), ('A+'), ('AB+'), ('O-'), ('AB-')) AS g(bg)
    ON CONFLICT (hospital_id, component, blood_group) DO NOTHING;

    -- ------------------------------------------------------------ the one circle
    SELECT community_id INTO v_circle
      FROM community WHERE name = 'United City Pilot Circle';
    IF v_circle IS NULL THEN
        INSERT INTO community (name, kind, location, join_policy, email_domain)
        VALUES ('United City Pilot Circle', 'area', v_loc, 'invite', 'umc.edu.bd')
        RETURNING community_id INTO v_circle;
    END IF;

    -- the codes the hospital can print on a poster: family claims a request, member joins the circle
    INSERT INTO community_invite (code, community_id, kind, uses_left, expires_at)
    VALUES ('FAMILY-UMCH', v_circle, 'family', NULL, now() + interval '1 year'),
           ('JOIN-UMCH',   v_circle, 'member', NULL, NULL)
    ON CONFLICT (code) DO UPDATE
       SET community_id = EXCLUDED.community_id, kind = EXCLUDED.kind;

    -- ------------------------------------------------------------ people
    -- one hospital staff account (the person who approves slips at the blood bank)
    INSERT INTO app_user (community_id, full_name, phone, password_hash, account_type,
                          phone_verified_at, must_change_password, password_changed_at)
    VALUES (v_circle, 'UMCH Blood Bank', v_staff_ph, crypt(v_pw, gen_salt('bf')), 'staff',
            now(), v_change, now())
    ON CONFLICT (phone) DO UPDATE
       SET full_name = EXCLUDED.full_name, password_hash = EXCLUDED.password_hash,
           account_type = 'staff', community_id = EXCLUDED.community_id,
           phone_verified_at = now(), must_change_password = v_change
    RETURNING user_id INTO v_staff;
    INSERT INTO hospital_staff (user_id, hospital_id, desk)
    VALUES (v_staff, v_hospital, 'blood bank')
    ON CONFLICT (user_id) DO UPDATE SET hospital_id = EXCLUDED.hospital_id;

    -- one circle leader (posts the code, sees who is available, never sees a verdict)
    INSERT INTO app_user (community_id, full_name, phone, password_hash, account_type,
                          phone_verified_at, must_change_password, password_changed_at)
    VALUES (v_circle, 'United City Circle Leader', v_leader_ph, crypt(v_pw, gen_salt('bf')), 'leader',
            now(), v_change, now())
    ON CONFLICT (phone) DO UPDATE
       SET full_name = EXCLUDED.full_name, password_hash = EXCLUDED.password_hash,
           account_type = 'leader', community_id = EXCLUDED.community_id,
           phone_verified_at = now(), must_change_password = v_change
    RETURNING user_id INTO v_leader;
    INSERT INTO community_member (community_id, user_id, proven_by)
    VALUES (v_circle, v_leader, 'leader')
    ON CONFLICT DO NOTHING;

    -- one ops admin (the desk that relays calls, watches overdue approvals and pays the rider)
    INSERT INTO app_user (community_id, full_name, phone, password_hash, account_type,
                          phone_verified_at, must_change_password, password_changed_at)
    VALUES (v_circle, 'BloodRide Ops Duty', v_ops_ph, crypt(v_pw, gen_salt('bf')), 'admin',
            now(), v_change, now())
    ON CONFLICT (phone) DO UPDATE
       SET full_name = EXCLUDED.full_name, password_hash = EXCLUDED.password_hash,
           account_type = 'admin', phone_verified_at = now(), must_change_password = v_change
    RETURNING user_id INTO v_ops;

    -- ONE donor: O+, verified, inside the circle, 400 m from UMCH, eligible today
    INSERT INTO app_user (community_id, full_name, phone, password_hash, account_type,
                          phone_verified_at, must_change_password, password_changed_at)
    VALUES (v_circle, 'Pilot Donor (O+)', v_donor_ph, crypt(v_pw, gen_salt('bf')), 'member',
            now(), v_change, now())
    ON CONFLICT (phone) DO UPDATE
       SET full_name = EXCLUDED.full_name, password_hash = EXCLUDED.password_hash,
           account_type = 'member', community_id = EXCLUDED.community_id,
           phone_verified_at = now(), must_change_password = v_change
    RETURNING user_id INTO v_donor;

    INSERT INTO donor (user_id, blood_group, home_location, is_available, max_km, sex)
    VALUES (v_donor, 'O+', ST_Project(v_loc, 400, radians(45))::geography, true, 15, 'male')
    ON CONFLICT (user_id) DO UPDATE
       SET blood_group = 'O+', home_location = EXCLUDED.home_location,
           is_available = true, next_eligible_date = NULL, max_km = 15;

    -- the verdict is clean and valid: the health gate lets this donor accept for 90 days
    INSERT INTO health_verdict (donor_id, verdict, valid_until)
    VALUES (v_donor, 'can_donate', current_date + 90)
    ON CONFLICT (donor_id) DO UPDATE
       SET verdict = 'can_donate', wait_until = NULL,
           valid_until = current_date + 90, decided_at = now();

    INSERT INTO community_member (community_id, user_id, proven_by)
    VALUES (v_circle, v_donor, 'invite_code')
    ON CONFLICT DO NOTHING;

    -- ONE rider: vetted, on duty, 500 m from UMCH, with a live GPS fix
    INSERT INTO app_user (community_id, full_name, phone, password_hash, account_type,
                          phone_verified_at, must_change_password, password_changed_at)
    VALUES (v_circle, 'Pilot Rider', v_rider_ph, crypt(v_pw, gen_salt('bf')), 'member',
            now(), v_change, now())
    ON CONFLICT (phone) DO UPDATE
       SET full_name = EXCLUDED.full_name, password_hash = EXCLUDED.password_hash,
           account_type = 'member', community_id = EXCLUDED.community_id,
           phone_verified_at = now(), must_change_password = v_change
    RETURNING user_id INTO v_rider;

    INSERT INTO rider (user_id, rider_type, licence_no, plate_no, on_duty, last_location, location_at)
    VALUES (v_rider, 'volunteer', 'PILOT-DL-0001', 'DHAKA-METRO-HA-1111', true,
            ST_Project(v_loc, 500, radians(200))::geography, now())
    ON CONFLICT (user_id) DO UPDATE
       SET on_duty = true, last_location = EXCLUDED.last_location, location_at = now();

    INSERT INTO community_member (community_id, user_id, proven_by)
    VALUES (v_circle, v_rider, 'invite_code')
    ON CONFLICT DO NOTHING;

    -- the numbers the ops desk rings when a blood bank is late (edit before a real pilot)
    INSERT INTO ops_contact (role, name, phone, sort) VALUES
      ('Ops on call',   'BloodRide duty phone', v_ops_ph, 1),
      ('Blood bank',    'UMCH blood bank',      v_staff_ph, 2),
      ('Triage nurse',  'UMCH triage',          v_staff_ph, 3)
    ON CONFLICT DO NOTHING;

    RAISE NOTICE 'pilot seeded: hospital %, circle %, donor %, rider %',
                  v_hospital, v_circle, v_donor, v_rider;
END $$;

COMMIT;
