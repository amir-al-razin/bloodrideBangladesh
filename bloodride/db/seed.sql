-- BloodRide sample data (phase 1). Owner: see docs/packages.json
-- 3 hospitals (each with a staff login), 6 communities with proof and invite codes, 1 admin,
-- 3,000 student donors around Dhaka with health verdicts and circle membership, past donations,
-- 3 volunteer riders, historic requests for the reports, and the first fare_rate row.
-- setseed() makes it the same on every machine.
-- Coordinates are approximate.

SELECT setseed(0.42);

-- One bcrypt hash for every seeded account (hashing 3,000 rows one by one would take half a minute).
CREATE TEMP TABLE seeded_pw AS SELECT crypt('sprint2-login', gen_salt('bf')) AS h;

INSERT INTO hospital (name, address, location) VALUES
  ('Dhaka Medical College Hospital', 'Bakshibazar, Dhaka',  ST_MakePoint(90.3976, 23.7256)::geography),
  ('Bangladesh Medical University Hospital', 'Shahbagh, Dhaka',   -- formerly BSMMU (renamed 2025)
   ST_MakePoint(90.3949, 23.7389)::geography),
  ('Square Hospital', 'Panthapath, Dhaka', ST_MakePoint(90.3816, 23.7527)::geography);

INSERT INTO community (name, kind, location, join_policy, email_domain) VALUES
  ('Islamic University of Technology', 'institution', ST_MakePoint(90.3792, 23.9480)::geography, 'email', 'iut-dhaka.edu'),
  ('University of Dhaka',              'institution', ST_MakePoint(90.3929, 23.7337)::geography, 'email', 'du.ac.bd'),
  ('BUET',                             'institution', ST_MakePoint(90.3925, 23.7265)::geography, 'email', 'buet.ac.bd'),
  ('Dhanmondi',                        'area',        ST_MakePoint(90.3740, 23.7460)::geography, 'open',  NULL),
  ('Badhan Central',                   'club',        ST_MakePoint(90.3950, 23.7390)::geography, 'invite', NULL),
  ('Sandhani',                         'club',        ST_MakePoint(90.3976, 23.7256)::geography, 'invite', NULL);

-- One code per community that a human can type: member codes join the circle, family codes aim a request.
INSERT INTO community_invite (code, community_id, kind, uses_left, expires_at)
SELECT 'JOIN-' || upper(substr(md5(name), 1, 4)), community_id, 'member', NULL, NULL FROM community;
INSERT INTO community_invite (code, community_id, kind, uses_left, expires_at)
SELECT 'FAMILY-' || upper(substr(md5(name), 1, 4)), community_id, 'family', NULL, now() + interval '1 year'
  FROM community;

-- admin. Demo accounts all use the password  bloodride123  (change before any real use)
INSERT INTO app_user (full_name, phone, password_hash, account_type)
VALUES ('BloodRide Admin', '01700000000', crypt('bloodride123', gen_salt('bf')), 'admin');

-- one blood-bank staff login per hospital: they approve requests before donors are alerted
WITH u AS (
    INSERT INTO app_user (full_name, phone, password_hash, account_type) VALUES
      ('DMCH Blood Bank',   '01500000001', crypt('bloodride123', gen_salt('bf')), 'staff'),
      ('BMU Blood Bank',    '01500000002', crypt('bloodride123', gen_salt('bf')), 'staff'),
      ('Square Blood Bank', '01500000003', crypt('bloodride123', gen_salt('bf')), 'staff')
    RETURNING user_id, phone
)
INSERT INTO hospital_staff (user_id, hospital_id)
SELECT user_id, right(phone, 1)::int FROM u;

-- 3,000 donors across the six circles (the brief asks for thousands of rows, and the index evidence
-- needs a table that is big enough for the plan to change). Blood groups follow a rough
-- Bangladesh mix (B+ and O+ most common, negatives rare). Each donor lives 2-14 km from their circle.
WITH g AS (
    SELECT i,
           1 + (i % 6) AS community_id,
           random() AS r_group, random() AS r_ang, random() AS r_dist
      FROM generate_series(1, 3000) AS i
), u AS (
    INSERT INTO app_user (community_id, full_name, phone, password_hash, account_type)
    SELECT community_id, 'Donor ' || i, '0171' || lpad(i::text, 7, '0'), (SELECT h FROM seeded_pw), 'member'
      FROM g ORDER BY i
    RETURNING user_id, community_id, phone
)
INSERT INTO donor (user_id, blood_group, home_location)
SELECT u.user_id,
       CASE WHEN g.r_group < 0.30 THEN 'B+'  WHEN g.r_group < 0.58 THEN 'O+'
            WHEN g.r_group < 0.82 THEN 'A+'  WHEN g.r_group < 0.92 THEN 'AB+'
            WHEN g.r_group < 0.945 THEN 'B-' WHEN g.r_group < 0.97 THEN 'O-'
            WHEN g.r_group < 0.988 THEN 'A-' ELSE 'AB-' END,
       ST_Project(c.location::geography, 2000 + g.r_dist * 12000, radians(g.r_ang * 360))::geography
  FROM u
  JOIN g ON u.phone = '0171' || lpad(g.i::text, 7, '0')
  JOIN community c ON c.community_id = u.community_id;

-- proven circle membership: the university circles accept an institute email domain, the rest an invite code
INSERT INTO community_member (community_id, user_id, proven_by)
SELECT u.community_id, u.user_id,
       CASE WHEN c.join_policy = 'email' THEN 'email_domain' ELSE 'invite_code' END
  FROM app_user u JOIN community c USING (community_id)
 WHERE u.phone LIKE '0171%';

-- health verdicts for everyone, exactly what "answered every question with no" produces:
-- can donate, ask again in three months. A few are inside a wait, a very few are permanently out.
-- random() in the FROM subquery, not in an uncorrelated LATERAL: an uncorrelated LATERAL is
-- evaluated once, which quietly gave every donor the same verdict the first time this was written.
INSERT INTO health_verdict (donor_id, verdict, wait_until, valid_until)
SELECT x.user_id,
       CASE WHEN x.r < 0.02 THEN 'cannot' WHEN x.r < 0.05 THEN 'wait' ELSE 'can_donate' END,
       CASE WHEN x.r >= 0.02 AND x.r < 0.05 THEN current_date + (7 + (x.r * 1000)::int) ELSE NULL END,
       CASE WHEN x.r < 0.05 THEN NULL ELSE current_date + 90 END
  FROM (SELECT user_id, random() AS r FROM donor) x;

-- two named demo donors with AB- near Dhaka Medical College (for the two-phone demo)
WITH u AS (
    INSERT INTO app_user (community_id, full_name, phone, password_hash, account_type) VALUES
      (1, 'Demo Donor One', '01800000001', crypt('bloodride123', gen_salt('bf')), 'member'),
      (2, 'Demo Donor Two', '01800000002', crypt('bloodride123', gen_salt('bf')), 'member')
    RETURNING user_id, phone
)
INSERT INTO donor (user_id, blood_group, home_location)
SELECT user_id, 'AB-',
       CASE WHEN phone = '01800000001' THEN ST_MakePoint(90.3890, 23.7320)::geography
            ELSE ST_MakePoint(90.4060, 23.7400)::geography END
  FROM u;

INSERT INTO community_member (community_id, user_id, proven_by)
SELECT u.community_id, u.user_id, 'email_domain'
  FROM app_user u WHERE u.phone IN ('01800000001', '01800000002');

-- the two demo donors answered every question with no, so they can donate today
INSERT INTO health_verdict (donor_id, verdict, valid_until)
SELECT user_id, 'can_donate', current_date + 90 FROM app_user WHERE phone IN ('01800000001', '01800000002');

-- one referral chain for the demo: donor 01800000002 was invited by 01800000001
INSERT INTO referral (invitee_id, inviter_id, community_id)
SELECT a.user_id, b.user_id, a.community_id FROM app_user a, app_user b
 WHERE a.phone = '01800000002' AND b.phone = '01800000001';

-- no more "show my number": that feature is deleted (docs/DECISIONS.md, 1 Dec)

-- past donations for about 60% of donors, 10 to 400 days ago.
-- The trigger trg_set_next_eligible fills donor.next_eligible_date from these rows,
-- so roughly 1 in 5 of them is still inside the 90-day wait.
INSERT INTO donation (donor_id, donated_on, source)
SELECT d.user_id, current_date - (10 + floor(random() * 390))::int, 'self_reported'
  FROM donor d
  JOIN app_user u USING (user_id)
 WHERE u.phone LIKE '0171%' AND random() < 0.6;

-- a circle leader per institution, so the leader console has real owners
WITH u AS (
    INSERT INTO app_user (community_id, full_name, phone, password_hash, account_type) VALUES
      (1, 'IUT Circle Leader', '01750000001', crypt('bloodride123', gen_salt('bf')), 'leader'),
      (2, 'DU Circle Leader',  '01750000002', crypt('bloodride123', gen_salt('bf')), 'leader'),
      (3, 'BUET Circle Leader','01750000003', crypt('bloodride123', gen_salt('bf')), 'leader')
    RETURNING user_id, community_id
)
INSERT INTO community_member (community_id, user_id, proven_by)
SELECT community_id, user_id, 'leader' FROM u;

-- three student volunteer riders
WITH u AS (
    INSERT INTO app_user (community_id, full_name, phone, password_hash, account_type) VALUES
      (1, 'Rider IUT',   '01900000001', (SELECT h FROM seeded_pw), 'member'),
      (2, 'Rider DU',    '01900000002', (SELECT h FROM seeded_pw), 'member'),
      (3, 'Rider BUET',  '01900000003', (SELECT h FROM seeded_pw), 'member'),
      (4, 'Rider Dhanmondi', '01900000004', (SELECT h FROM seeded_pw), 'member'),
      (5, 'Rider Badhan','01900000005', (SELECT h FROM seeded_pw), 'member'),
      (6, 'Rider Sandhani', '01900000006', (SELECT h FROM seeded_pw), 'member')
    RETURNING user_id, phone
)
INSERT INTO rider (user_id, rider_type, licence_no, plate_no, on_duty)
SELECT user_id, 'volunteer', 'DL-' || right(phone, 4), 'DHAKA-METRO-HA-' || right(phone, 4), true FROM u;

-- first fare rate: Pathao's last published bike rates (2022)
INSERT INTO fare_rate (base_bdt, per_km_bdt, per_min_bdt, min_fare_bdt, effective_from)
VALUES (25, 15, 0.50, 50, '2026-11-01');

-- ---------- history, so the reports have something to read
-- 300 finished requests spread over the last 90 days, with their alerts. They are 'closed' and their
-- slips are 'verified', so they never show up in the staff queue and never escalate (nothing to do).
WITH r AS (
    SELECT i, 1 + (i % 6) AS community_id, 1 + (i % 3) AS hospital_id
      FROM generate_series(1, 300) AS i
), slip AS (
    INSERT INTO requisition_slip (image_path, image_hash, check_status, reviewed_by, reviewed_at)
    SELECT 'history.png', 'history-slip-' || i, 'verified',
           (SELECT user_id FROM app_user WHERE phone = '01700000000'),
           now() - (i || ' days')::interval + interval '3 minutes'
      FROM r
    RETURNING slip_id, image_hash
), req AS (
    INSERT INTO blood_request (slip_id, hospital_id, requester_id, blood_group, bags_needed,
                               urgency, needed_by, status, community_id, community_verified,
                               search_round, last_wave_at, created_at)
    SELECT s.slip_id, x.hospital_id,
           (SELECT user_id FROM app_user WHERE phone = '01700000000'),
           'AB-', 1, 'urgent',
           now() - (x.i || ' days')::interval, 'closed', x.community_id, x.i % 4 = 0,
           2, now() - (x.i || ' days')::interval + interval '10 minutes',
           now() - (x.i || ' days')::interval
      FROM r x
      JOIN slip s ON s.image_hash = 'history-slip-' || x.i
    RETURNING request_id, created_at
)
INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km, sent_at, seen_at, response, responded_at)
SELECT req.request_id, d.user_id, 1 + (req.request_id % 2), round((1 + random() * 8)::numeric, 2),
       req.created_at + interval '4 minutes',
       req.created_at + interval '6 minutes',
       CASE WHEN req.request_id % 3 = 0 THEN 'declined' ELSE 'accepted' END,
       req.created_at + interval '7 minutes'
  FROM req
  JOIN LATERAL (SELECT d.user_id
                  FROM donor d JOIN health_verdict hv ON hv.donor_id = d.user_id
                 WHERE hv.verdict = 'can_donate'
                   AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= current_date)
                 ORDER BY d.user_id LIMIT 1 OFFSET (req.request_id * 7 % 900)) d ON true;

-- Who the ops desk rings. Real numbers go here before a pilot; these are the demo placeholders.
INSERT INTO ops_contact (role, name, phone, sort) VALUES
  ('Ops on call',            'BloodRide duty phone', '01700000000', 1),
  ('Dhaka Medical blood bank','DMCH blood bank desk', '01500000001', 2),
  ('BMU blood bank',         'BMU blood bank desk',  '01500000002', 3),
  ('Square blood bank',      'Square blood bank desk','01500000003', 4);

-- The health questionnaire (phase 1, slice 3). The rules live in a table so they can be checked
-- against a real blood bank's donor form without touching code. block_days null = permanent refusal.
-- The app sends only the keys the donor said yes to, and set_health_verdict stores only the verdict.
INSERT INTO health_question (q_key, question, block_days, sort) VALUES
  ('too_young_or_light', 'Are you under 18 or over 60, or under 45 kg?', NULL, 1),
  ('fever_2w',           'Fever, cold or antibiotics in the last 2 weeks?', 14, 2),
  ('tattoo_6m',          'Tattoo, piercing, surgery or transfusion in the last 6 months?', 180, 3),
  ('ever_hiv',           'Ever told you have HIV, hepatitis B or C, a blood disorder, heart disease or cancer?', NULL, 4),
  ('injected_drugs',     'Ever injected drugs?', NULL, 5);

DROP TABLE seeded_pw;
