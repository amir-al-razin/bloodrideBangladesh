-- BloodRide roles and row-level security (phase 1, slice 0). Owner: see docs/packages.json
--
-- Why this exists at all: the course brief asks for at least two roles whose privileges genuinely
-- differ, and the product needs it too. A rider must not be able to read donor health. A donor must
-- not be able to read another donor's row. The rules live here, in the database, so a bug in the
-- website cannot hand out something it should not.
--
-- How it works: every row that belongs to a person is filtered by bloodride.uid, a session setting.
--   SET ROLE bloodride_donor; SET bloodride.uid = 42;
--   SELECT count(*) FROM donor;   -- 1, only their own row
-- The API connects as the table owner (postgres), which is exempt from these policies by default.
-- That is a known and deliberate gap for phase 1: forcing the owner would mean the API has to
-- assume a role on every request, and that is heavier than the demo needs today. Written down in
-- docs/DECISIONS.md.
--
-- Roles live in the cluster, not the database, so this file is written to be re-runnable: every
-- role and policy is created only if it is missing.

DO $$
DECLARE r text;
BEGIN
    FOREACH r IN ARRAY ARRAY['bloodride_donor', 'bloodride_rider', 'bloodride_staff', 'bloodride_ops'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('CREATE ROLE %I NOLOGIN', r);
        END IF;
    END LOOP;
END $$;

GRANT USAGE ON SCHEMA public TO bloodride_donor, bloodride_rider, bloodride_staff, bloodride_ops;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO bloodride_ops;
GRANT SELECT ON donor, donor_alert, mission, app_user, health_verdict, community, community_member,
               hospital, fare_rate TO bloodride_donor;
GRANT SELECT ON donor, mission, app_user, community, community_member, hospital TO bloodride_rider;
GRANT SELECT ON v_slip_review_queue, v_request_progress, hospital, hospital_staff TO bloodride_staff;
GRANT SELECT, INSERT ON message TO bloodride_donor, bloodride_rider;
GRANT SELECT ON v_request_messages, v_circle_health TO bloodride_donor;
GRANT SELECT ON rider, trip, fare_rate TO bloodride_rider;
GRANT INSERT ON trip TO bloodride_rider;

-- ---------------------------------------------------------------
-- Row-level security: switched on for the tables where "not yours" is a real question.
-- ---------------------------------------------------------------
ALTER TABLE donor           ENABLE ROW LEVEL SECURITY;
ALTER TABLE donor_alert     ENABLE ROW LEVEL SECURITY;
ALTER TABLE mission         ENABLE ROW LEVEL SECURITY;
ALTER TABLE trip            ENABLE ROW LEVEL SECURITY;
ALTER TABLE health_verdict  ENABLE ROW LEVEL SECURITY;
ALTER TABLE message         ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_user        ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION current_uid() RETURNS int
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('bloodride.uid', true), '')::int $$;

DROP POLICY IF EXISTS donor_own             ON donor;
DROP POLICY IF EXISTS donor_alert_own       ON donor_alert;
DROP POLICY IF EXISTS donor_mission_own     ON mission;
DROP POLICY IF EXISTS donor_verdict_own     ON health_verdict;
DROP POLICY IF EXISTS donor_user_own        ON app_user;
DROP POLICY IF EXISTS donor_message         ON message;
DROP POLICY IF EXISTS rider_mission_own     ON mission;
DROP POLICY IF EXISTS rider_trip_own        ON trip;
DROP POLICY IF EXISTS rider_message         ON message;
DROP POLICY IF EXISTS ops_sees_all_donor    ON donor;
DROP POLICY IF EXISTS ops_sees_all_verdict  ON health_verdict;
DROP POLICY IF EXISTS ops_sees_all_mission  ON mission;
DROP POLICY IF EXISTS ops_sees_all_message  ON message;
DROP POLICY IF EXISTS ops_sees_all_user     ON app_user;
DROP POLICY IF EXISTS ops_sees_all_alert    ON donor_alert;
DROP POLICY IF EXISTS ops_sees_all_trip     ON trip;

-- A donor sees their own row, their own alerts, their own mission, their own verdict, their own
-- thread. Nothing else, in either direction.
CREATE POLICY donor_own ON donor FOR SELECT TO bloodride_donor
    USING (user_id = current_uid());
CREATE POLICY donor_alert_own ON donor_alert FOR SELECT TO bloodride_donor
    USING (donor_id = current_uid());
CREATE POLICY donor_mission_own ON mission FOR SELECT TO bloodride_donor
    USING (donor_id = current_uid());
CREATE POLICY donor_verdict_own ON health_verdict FOR SELECT TO bloodride_donor
    USING (donor_id = current_uid());
CREATE POLICY donor_user_own ON app_user FOR SELECT TO bloodride_donor
    USING (user_id = current_uid());
CREATE POLICY donor_message ON message FOR SELECT TO bloodride_donor
    USING (EXISTS (SELECT 1 FROM donor_alert a
                    WHERE a.request_id = message.request_id AND a.donor_id = current_uid()));

-- A rider sees their own mission and its legs, and nothing about anyone's health.
CREATE POLICY rider_mission_own ON mission FOR SELECT TO bloodride_rider
    USING (rider_id = current_uid());
CREATE POLICY rider_trip_own ON trip FOR SELECT TO bloodride_rider
    USING (EXISTS (SELECT 1 FROM mission m
                    WHERE m.mission_id = trip.mission_id AND m.rider_id = current_uid()));
CREATE POLICY rider_message ON message FOR SELECT TO bloodride_rider
    USING (EXISTS (SELECT 1 FROM mission m
                    JOIN donor_alert a ON a.request_id = m.request_id AND a.donor_id = m.donor_id
                    WHERE m.request_id = message.request_id AND m.rider_id = current_uid()));

-- Staff see hospital queues through the views they are granted. Ops is not restricted: it is the
-- team that runs the day, and every one of these is also written to the audit trail.
CREATE POLICY ops_sees_all_donor    ON donor          FOR SELECT TO bloodride_ops USING (true);
CREATE POLICY ops_sees_all_verdict  ON health_verdict FOR SELECT TO bloodride_ops USING (true);
CREATE POLICY ops_sees_all_mission  ON mission        FOR SELECT TO bloodride_ops USING (true);
CREATE POLICY ops_sees_all_message  ON message        FOR SELECT TO bloodride_ops USING (true);
CREATE POLICY ops_sees_all_user     ON app_user       FOR SELECT TO bloodride_ops USING (true);
CREATE POLICY ops_sees_all_alert    ON donor_alert    FOR SELECT TO bloodride_ops USING (true);
CREATE POLICY ops_sees_all_trip     ON trip           FOR SELECT TO bloodride_ops USING (true);

-- How the tests prove the separation without a login per person.
GRANT bloodride_donor TO CURRENT_USER;
GRANT bloodride_rider TO CURRENT_USER;
GRANT bloodride_staff TO CURRENT_USER;
GRANT bloodride_ops   TO CURRENT_USER;
