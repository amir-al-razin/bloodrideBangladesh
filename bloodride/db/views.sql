-- BloodRide views (Sprint 1).

-- Live request board: counts per request, read by the tracking page.
CREATE OR REPLACE VIEW v_request_progress AS
SELECT r.request_id,
       r.tracking_token,
       r.status,
       r.blood_group,
       r.bags_needed,
       r.urgency,
       r.needed_by,
       r.created_at,
       h.name                                                  AS hospital,
       s.check_status                                          AS slip_status,
       count(a.donor_id)                                       AS alerted,
       count(a.donor_id) FILTER (WHERE a.seen_at IS NOT NULL)  AS seen,
       count(a.donor_id) FILTER (WHERE a.response = 'declined') AS declined,
       count(a.donor_id) FILTER (WHERE a.response = 'accepted') AS accepted,
       count(a.donor_id) FILTER (WHERE a.response = 'backup')   AS backup,
       r.search_round                                          AS rounds,
       r.escalated_at,
       r.last_wave_at,
       s.reviewed_at                                           AS approved_at
  FROM blood_request r
  JOIN hospital h USING (hospital_id)
  JOIN requisition_slip s USING (slip_id)
  LEFT JOIN donor_alert a USING (request_id)
 GROUP BY r.request_id, h.name, s.check_status, s.reviewed_at;

-- Requests waiting for hospital approval, oldest first (the staff page).
-- auto_verified only means the slip reader found the expected details; a person still approves.
CREATE OR REPLACE VIEW v_slip_review_queue AS
SELECT s.slip_id, s.image_path, s.check_status AS reader_result, r.request_id, r.hospital_id,
       r.blood_group, r.bags_needed, r.urgency, r.needed_by,
       h.name AS hospital, u.full_name AS requester, u.phone, r.created_at, r.escalated_at,
       floor(extract(epoch FROM now() - r.created_at) / 60)::int AS minutes_waiting
  FROM requisition_slip s
  JOIN blood_request r USING (slip_id)
  JOIN hospital h USING (hospital_id)
  JOIN app_user u ON u.user_id = r.requester_id
 WHERE s.check_status IN ('needs_review', 'auto_verified') AND r.status <> 'cancelled'
 ORDER BY r.escalated_at IS NULL, r.created_at;     -- overdue ones first

-- The circle's own view (phase 1, slice 1). A leader sees how many members are available.
-- No health information, ever: this view cannot expose a verdict because it does not join it.
CREATE OR REPLACE VIEW v_circle_health AS
SELECT c.community_id, c.name, c.kind,
       count(m.user_id)                                        AS members,
       count(m.user_id) FILTER (WHERE d.is_available)          AS available,
       count(m.user_id) FILTER (WHERE d.user_id IS NULL)       AS not_donors
  FROM community c
  LEFT JOIN community_member m ON m.community_id = c.community_id
  LEFT JOIN donor d ON d.user_id = m.user_id
 GROUP BY c.community_id, c.name, c.kind;

-- The masked message thread for a request: who said it, never their number.
CREATE OR REPLACE VIEW v_request_messages AS
SELECT m.message_id, m.request_id, m.from_user_id,
       CASE WHEN m.from_user_id = r.requester_id THEN 'family' ELSE 'donor' END AS from_role,
       u.full_name, m.body, m.created_at, m.seen_at
  FROM message m
  JOIN blood_request r USING (request_id)
  JOIN app_user u ON u.user_id = m.from_user_id;

-- ===============================================================
-- Phase 1, slice 5 and 7: the counter, the ops queue, the reports.
-- ===============================================================

-- Missions in flight, for the blood bank counter and the ops board.
-- One row per donor on their way, with what the counter needs to see.
CREATE OR REPLACE VIEW v_live_missions AS
SELECT m.mission_id, m.request_id, m.donor_id, m.rider_id, m.status,
       m.travel_mode, m.car_booked_at, m.checklist_at, m.pickup_at, m.donated_at, m.rest_minutes,
       CASE WHEN m.donated_at IS NULL THEN NULL
            ELSE greatest(0, ceil(extract(epoch FROM (m.donated_at + make_interval(mins => m.rest_minutes)
                                                      - now())) / 60)::int) END AS rest_minutes_left,
       r.hospital_id, h.name AS hospital,
       d.blood_group,
       u.full_name AS donor_name,
       (SELECT t.quoted_fare_bdt FROM trip t WHERE t.mission_id = m.mission_id AND t.leg_no = 1) AS fare_leg1,
       (SELECT t.quoted_fare_bdt FROM trip t WHERE t.mission_id = m.mission_id AND t.leg_no = 2) AS fare_leg2,
       greatest(m.created_at, coalesce(m.pickup_at, m.created_at),
                coalesce((SELECT max(e.changed_at) FROM mission_event e WHERE e.mission_id = m.mission_id),
                         m.created_at)) AS last_move
  FROM mission m
  JOIN blood_request r USING (request_id)
  JOIN hospital h USING (hospital_id)
  JOIN donor d ON d.user_id = m.donor_id
  JOIN app_user u ON u.user_id = m.donor_id;

-- The certificate and the attendance letter: one row per donation through BloodRide.
CREATE OR REPLACE VIEW v_certificate AS
SELECT dn.donation_id, dn.donor_id, dn.donated_on, u.full_name AS donor_name,
       h.name AS hospital, h.address AS hospital_address,
       m.mission_id, r.request_id,
       coalesce(ci.feeling, 'unknown') AS check_in_feeling,
       coalesce(ci.created_at, NULL) AS checked_in_at
  FROM donation dn
  JOIN donor d ON d.user_id = dn.donor_id
  JOIN app_user u ON u.user_id = dn.donor_id
  JOIN mission m ON m.mission_id = dn.mission_id
  JOIN blood_request r ON r.request_id = m.request_id
  JOIN hospital h ON h.hospital_id = r.hospital_id
  LEFT JOIN check_in ci ON ci.donation_id = dn.donation_id;

-- ===============================================================
-- The five reports. Each one answers a question a doctor or an operator would ask.
-- ===============================================================

-- 1. How long does a blood bank take to approve a slip? Median, per hospital, with the worst case.
CREATE OR REPLACE VIEW v_report_approval_wait AS
SELECT h.name AS hospital,
       count(*) FILTER (WHERE s.reviewed_at IS NOT NULL)                       AS decided,
       round(percentile_cont(0.5) WITHIN GROUP (
             ORDER BY extract(epoch FROM (s.reviewed_at - r.created_at)) / 60)::numeric, 1) AS median_minutes,
       round(max(extract(epoch FROM (s.reviewed_at - r.created_at)) / 60)::numeric, 1)      AS slowest_minutes,
       count(*) FILTER (WHERE r.escalated_at IS NOT NULL)                       AS chased_by_ops
  FROM blood_request r
  JOIN requisition_slip s USING (slip_id)
  JOIN hospital h USING (hospital_id)
 GROUP BY h.name;

-- 2. Which circles ask, and which of their requests never got filled?
CREATE OR REPLACE VIEW v_report_unfilled AS
SELECT coalesce(c.name, 'no circle named') AS circle, c.kind,
       count(*)                                              AS requests,
       count(*) FILTER (WHERE r.status = 'filled')            AS filled,
       count(*) FILTER (WHERE r.status IN ('open', 'searching')) AS still_searching,
       count(*) FILTER (WHERE r.status = 'cancelled')         AS cancelled
  FROM blood_request r
  LEFT JOIN community c USING (community_id)
 GROUP BY c.name, c.kind
 ORDER BY requests DESC;

-- 3. Circle yield: of the donors we alerted in a circle, how many actually said yes?
--    This is the number that decides whether a circle is worth recruiting in.
CREATE OR REPLACE VIEW v_report_circle_yield AS
SELECT c.name AS circle, c.kind,
       count(DISTINCT a.donor_id)                                      AS donors_alerted,
       count(DISTINCT a.donor_id) FILTER (WHERE a.response = 'accepted') AS donors_accepted,
       round(100.0 * count(DISTINCT a.donor_id) FILTER (WHERE a.response = 'accepted')
             / nullif(count(DISTINCT a.donor_id), 0), 1)               AS accepted_pct,
       round(avg(a.distance_km), 1)                                    AS avg_km
  FROM donor_alert a
  JOIN app_user u ON u.user_id = a.donor_id
  LEFT JOIN community c ON c.community_id = u.community_id
 GROUP BY c.name, c.kind
 ORDER BY donors_accepted DESC;

-- 4. The referral tree: who invited whom, and how deep the chain goes (recursive).
CREATE OR REPLACE VIEW v_report_referral_tree AS
WITH RECURSIVE chain AS (
    SELECT rf.inviter_id AS root, rf.invitee_id, 1 AS depth
      FROM referral rf
     WHERE NOT EXISTS (SELECT 1 FROM referral up WHERE up.invitee_id = rf.inviter_id)
    UNION ALL
    SELECT ch.root, rf.invitee_id, ch.depth + 1
      FROM chain ch JOIN referral rf ON rf.inviter_id = ch.invitee_id
)
SELECT u.full_name AS inviter,
       (SELECT count(*) FROM chain ch WHERE ch.root = u.user_id)          AS people_in_chain,
       (SELECT max(ch.depth) FROM chain ch WHERE ch.root = u.user_id)     AS deepest_level,
       (SELECT count(*) FROM donation dn
         WHERE dn.donor_id IN (SELECT ch.invitee_id FROM chain ch WHERE ch.root = u.user_id)) AS donations_from_chain
  FROM app_user u
 WHERE EXISTS (SELECT 1 FROM referral rf WHERE rf.inviter_id = u.user_id)
 ORDER BY people_in_chain DESC;

-- 5. What each rider is owed, and what they completed. Fare is quoted per leg, both legs.
CREATE OR REPLACE VIEW v_report_rider_fares AS
SELECT u.full_name AS rider, rd.plate_no, rd.rider_type,
       count(DISTINCT m.mission_id) FILTER (WHERE m.status = 'completed')          AS trips_completed,
       count(DISTINCT m.mission_id) FILTER (WHERE m.status NOT IN ('completed', 'cancelled')) AS trips_open,
       coalesce(sum(t.quoted_fare_bdt) FILTER (WHERE m.status = 'completed'), 0)   AS fares_bdt,
       round(avg(t.quoted_fare_bdt) FILTER (WHERE m.status = 'completed'), 0)      AS avg_fare_bdt
  FROM rider rd
  JOIN app_user u ON u.user_id = rd.user_id
  LEFT JOIN mission m ON m.rider_id = rd.user_id
  LEFT JOIN trip t ON t.mission_id = m.mission_id
 GROUP BY u.full_name, rd.plate_no, rd.rider_type
 ORDER BY fares_bdt DESC;

-- Everything a human must look at right now, in one list. Ops works from this, not from memory.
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
   AND m.status IN ('reserved', 'en_route') AND m.created_at < now() - interval '5 minutes'
UNION ALL
SELECT 'stalled_trip', m.mission_id,
       'Mission ' || m.mission_id || ' has not moved in 20 minutes',
       greatest(m.created_at, coalesce((SELECT max(e.changed_at) FROM mission_event e
                                         WHERE e.mission_id = m.mission_id), m.created_at)),
       r.hospital_id
  FROM mission m JOIN blood_request r USING (request_id)
 WHERE m.status IN ('en_route', 'at_hospital', 'resting', 'returning')
   AND greatest(m.created_at, coalesce((SELECT max(e.changed_at) FROM mission_event e
                                         WHERE e.mission_id = m.mission_id), m.created_at))
       < now() - interval '20 minutes'
UNION ALL
SELECT 'unwell_donor', ci.check_in_id,
       'A donor said they felt unwell after donating (mission ' || dn.mission_id || ')',
       ci.created_at, r.hospital_id
  FROM check_in ci
  JOIN donation dn USING (donation_id)
  JOIN mission m ON m.mission_id = dn.mission_id
  JOIN blood_request r USING (request_id)
 WHERE ci.feeling = 'unwell'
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
 WHERE u.is_blocked;
