-- 0025: use the made-up Demo General Hospital in demo and pilot data.
--
-- Replaces United Medical College Hospital / UMCH wherever it appeared in seeded rows, the seed
-- trigger (which runs after this migration when build.sh applies seed.sql) and the pilot seed.
-- IDs, coordinates, phones, passwords and behaviour are unchanged. Applied migrations 0014/0020/0021
-- stay untouched; the trigger function and existing rows are replaced here.


UPDATE hospital
   SET name = 'Demo General Hospital', address = 'Dhaka (sample data)'
 WHERE name = 'United Medical College Hospital';

UPDATE app_user
   SET full_name = replace(full_name, 'UMCH Blood Bank', 'DGH Demo Blood Bank')
 WHERE full_name = 'UMCH Blood Bank';
UPDATE app_user
   SET full_name = replace(full_name, 'United City Donor ', 'Demo City Donor ')
 WHERE full_name LIKE 'United City Donor %';
UPDATE app_user SET full_name = 'Rider DGH Demo 1' WHERE full_name = 'Rider United City 1';
UPDATE app_user SET full_name = 'Rider DGH Demo 2' WHERE full_name = 'Rider United City 2';
UPDATE app_user
   SET full_name = 'Demo City Circle Leader'
 WHERE full_name = 'United City Circle Leader';

UPDATE community
   SET name = 'Demo City (DGH Demo & Demo University)', email_domain = 'dgh.example'
 WHERE name = 'United City (UMC & UIU)';
UPDATE community
   SET name = 'Demo City Pilot Circle', email_domain = 'dgh.example'
 WHERE name = 'United City Pilot Circle';

UPDATE charity_fund
   SET name = 'Demo General Health Charity Fund'
 WHERE name = 'United City Health Charity Fund';

UPDATE community_invite SET code = 'FAMILY-DGH' WHERE code = 'FAMILY-UMCH';
UPDATE community_invite SET code = 'JOIN-DGH' WHERE code = 'JOIN-UMCH';

UPDATE known_doctor
   SET bmdc_reg_no = 'FICT-DGH-01', full_name = 'Dr. Fictional Paediatrician One'
 WHERE bmdc_reg_no = 'FICT-UMCH-01';

UPDATE ops_contact
   SET name = replace(replace(name, 'UMCH blood bank', 'DGH Demo blood bank'), 'UMCH triage', 'DGH Demo triage')
 WHERE name LIKE 'UMCH %';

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
       OR EXISTS (SELECT 1 FROM hospital WHERE name = 'Demo General Hospital') THEN
        RETURN NULL;
    END IF;

    v_pw := crypt('sprint2-login', gen_salt('bf'));

    INSERT INTO hospital (name, address, location)
    VALUES ('Demo General Hospital',
            'Dhaka (sample data)',
            ST_MakePoint(90.4470, 23.7979)::geography)
    RETURNING hospital_id INTO v_umch_id;

    INSERT INTO app_user (full_name, phone, password_hash, account_type)
    VALUES ('DGH Demo Blood Bank', '01500000004', crypt('bloodride123', gen_salt('bf')), 'staff')
    RETURNING user_id INTO v_staff_id;

    INSERT INTO hospital_staff (user_id, hospital_id)
    VALUES (v_staff_id, v_umch_id);

    INSERT INTO community (name, kind, location, join_policy, email_domain)
    VALUES ('Demo City (DGH Demo & Demo University)', 'institution',
            ST_MakePoint(90.4485, 23.7982)::geography, 'invite', 'dgh.example')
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
        SELECT v_comm_id, 'Demo City Donor ' || i, phone, v_pw, 'member'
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
    VALUES (v_comm_id, 'Rider DGH Demo 1', '01900000004', v_pw, 'member')
    ON CONFLICT (phone) DO UPDATE
       SET community_id = v_comm_id, full_name = EXCLUDED.full_name
    RETURNING user_id INTO v_rider1_id;

    INSERT INTO app_user (community_id, full_name, phone, password_hash, account_type)
    VALUES (v_comm_id, 'Rider DGH Demo 2', '01900000005', v_pw, 'member')
    ON CONFLICT (phone) DO UPDATE
       SET community_id = v_comm_id, full_name = EXCLUDED.full_name
    RETURNING user_id INTO v_rider2_id;

    INSERT INTO rider (user_id, rider_type, licence_no, plate_no, on_duty)
    VALUES
      (v_rider1_id, 'volunteer', 'DL-0004', 'DHAKA-METRO-HA-0004', true),
      (v_rider2_id, 'volunteer', 'DL-0005', 'DHAKA-METRO-HA-0005', true)
    ON CONFLICT (user_id) DO UPDATE SET on_duty = true;

    INSERT INTO charity_fund (community_id, name, balance_bdt)
    VALUES (v_comm_id, 'Demo General Health Charity Fund', 5000)
    ON CONFLICT (name) DO NOTHING;

    UPDATE known_doctor kd
       SET hospital_id = h.hospital_id
      FROM hospital h
     WHERE kd.hospital_id IS NULL
       AND (
           (kd.bmdc_reg_no IN ('X-90001', 'X-90002') AND h.name = 'Dhaka Medical College Hospital')
           OR (kd.bmdc_reg_no = 'X-90003' AND h.name = 'Bangladesh Medical University Hospital')
           OR (kd.bmdc_reg_no = 'X-90004' AND h.name = 'Square Hospital')
       );

    INSERT INTO known_doctor (bmdc_reg_no, full_name, hospital_id, department, verified, emp_id)
    VALUES
      ('FICT-DGH-01', 'Dr. Fictional Paediatrician One', v_umch_id, 'Paediatrics', true, '9001'),
      ('X-90006', 'Dr. Fictional Paediatrician Two', v_umch_id, 'Paediatrics', true, '9002')
    ON CONFLICT (bmdc_reg_no) DO UPDATE
       SET hospital_id = EXCLUDED.hospital_id,
           full_name   = EXCLUDED.full_name,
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

INSERT INTO schema_version (version) VALUES ('0025_demo_general_hospital') ON CONFLICT DO NOTHING;
