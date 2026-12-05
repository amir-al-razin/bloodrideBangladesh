#!/usr/bin/env bash
# Index evidence for the report (phase 1, slice 0). Tasks S0-3 and S0-4.
#
# Runs the two searches that matter on a table big enough for the answer to be honest: 50,000 extra
# donors are inserted inside a transaction that is rolled back, so the sample data is never touched.
# Each search is run twice, with the index and with it dropped, on exactly the same rows.
#
#   bash scripts/test.sh     # first: builds bloodride_test
#   bash scripts/explain.sh  # then: writes docs/evidence/index-before-after.txt
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="$ROOT/../docs/evidence/index-before-after.txt"
DB=${EVIDENCE_DB:-bloodride_test}
. "$(dirname "$0")/db_env.sh"
PSQL=(psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB" -At -v ON_ERROR_STOP=1)

mkdir -p "$(dirname "$OUT")"

# A big donor table, measured, then thrown away. Same rows in both plans, which is the whole point.
measure_spatial() {
  "${PSQL[@]}" <<'SQL'
BEGIN;
SELECT setseed(0.7);
INSERT INTO app_user (full_name, phone, password_hash, account_type)
SELECT 'Evidence Donor ' || i, '0155' || lpad(i::text, 7, '0'), 'x', 'member'
  FROM generate_series(1, 50000) AS i;
INSERT INTO donor (user_id, blood_group, home_location)
SELECT u.user_id, 'AB-',
       ST_Project(h.location::geography, 500 + random() * 60000, radians(random() * 360))::geography
  FROM app_user u JOIN hospital h ON h.hospital_id = 1
 WHERE u.phone LIKE '0155%';
ANALYZE donor;
SELECT 'rows: ' || count(*) FROM donor;

\echo '-- WITH donor_home_gix'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT d.user_id FROM donor d JOIN hospital h ON h.hospital_id = 1
 WHERE d.blood_group = 'AB-' AND ST_DWithin(d.home_location, h.location, 5000)
 ORDER BY ST_Distance(d.home_location, h.location) LIMIT 10;

DROP INDEX donor_home_gix;
\echo '-- WITHOUT donor_home_gix (dropped inside this transaction only)'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT d.user_id FROM donor d JOIN hospital h ON h.hospital_id = 1
 WHERE d.blood_group = 'AB-' AND ST_DWithin(d.home_location, h.location, 5000)
 ORDER BY ST_Distance(d.home_location, h.location) LIMIT 10;
ROLLBACK;
SQL
}

measure_staff_queue() {
  "${PSQL[@]}" <<'SQL'
BEGIN;
SELECT setseed(0.9);
-- 20,000 finished requests, so the state index has something to skip over
INSERT INTO requisition_slip (image_path, image_hash, check_status)
SELECT 'evidence.png', 'evidence-' || i, 'verified' FROM generate_series(1, 20000) AS i;
INSERT INTO blood_request (slip_id, hospital_id, requester_id, blood_group, bags_needed, urgency,
                           needed_by, status, created_at)
SELECT s.slip_id, 1, 1, 'AB-', 1, 'urgent', now(), 'closed', now() - (random() * 300 || ' days')::interval
  FROM requisition_slip s WHERE s.image_hash LIKE 'evidence-%';
ANALYZE blood_request;
SELECT 'rows: ' || count(*) FROM blood_request;

\echo '-- WITH blood_request_state_idx'
EXPLAIN (ANALYZE, COSTS OFF)
SELECT request_id FROM blood_request WHERE status = 'open' ORDER BY created_at;

DROP INDEX blood_request_state_idx;
\echo '-- WITHOUT blood_request_state_idx'
EXPLAIN (ANALYZE, COSTS OFF)
SELECT request_id FROM blood_request WHERE status = 'open' ORDER BY created_at;
ROLLBACK;
SQL
}

{
  echo "Index evidence, $(date -u +%Y-%m-%dT%H:%MZ)"
  echo "Database: $DB   donors: $("${PSQL[@]}" -c 'SELECT count(*) FROM donor')   requests: $("${PSQL[@]}" -c 'SELECT count(*) FROM blood_request')"
  echo
  echo "Both queries below run twice on identical rows, inside a transaction that is rolled back."
  echo "The extra 50,000 donors and 20,000 requests exist only for the duration of the measurement."
  echo
  echo "=================================================================="
  echo "1. Donors of one blood group within 5 km of a hospital, nearest first"
  echo "   Spatial search: ST_DWithin + ST_Distance (PostGIS, GiST index)"
  echo "=================================================================="
  measure_spatial
  echo
  echo "=================================================================="
  echo "2. The staff queue: requests still waiting for approval, oldest first"
  echo "   B-tree index on (status, created_at)"
  echo "=================================================================="
  measure_staff_queue
} > "$OUT" 2>&1

echo "written: $OUT"
grep -E "Execution Time|Index Scan|Seq Scan|rows: " "$OUT"
