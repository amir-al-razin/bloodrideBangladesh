-- Optional rides: not every donor needs a motorbike escort.
-- Donors going alone (ride_requested = false) get an arrival_code immediately, stay out of the
-- rider dispatch queue, and can be checked in directly at the blood bank counter from 'reserved'.
ALTER TABLE mission
  ADD COLUMN IF NOT EXISTS ride_requested boolean NOT NULL DEFAULT true;

CREATE OR REPLACE PROCEDURE set_mission_ride_preference(
    p_mission_id int,
    p_donor_id int,
    p_needs_ride boolean,
    INOUT p_arrival_code char(4) DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status   text;
    v_rider_id int;
    v_code     char(4);
BEGIN
    SELECT status, rider_id, arrival_code INTO v_status, v_rider_id, v_code
      FROM mission
     WHERE mission_id = p_mission_id AND donor_id = p_donor_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF v_rider_id IS NOT NULL OR v_status <> 'reserved' THEN
        RAISE EXCEPTION 'wrong_stage: ride preference can only change before a rider is assigned'
              USING ERRCODE = 'BR031';
    END IF;

    IF NOT p_needs_ride AND v_code IS NULL THEN
        v_code := lpad(floor(random() * 10000)::int::text, 4, '0');
    END IF;

    UPDATE mission
       SET ride_requested = p_needs_ride,
           travel_mode    = CASE WHEN p_needs_ride THEN 'escorted' ELSE 'self' END,
           arrival_code   = v_code
     WHERE mission_id = p_mission_id;

    p_arrival_code := v_code;
END $$;

-- Allow self-travel donors (status = 'reserved', travel_mode = 'self') to check in directly at the counter.
CREATE OR REPLACE PROCEDURE arrival_at_counter(
    p_mission_id int, p_staff_id int, p_code text,
    INOUT p_status text DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status      text;
    v_travel_mode text;
    v_hospital    int;
BEGIN
    SELECT m.status, m.travel_mode, r.hospital_id INTO v_status, v_travel_mode, v_hospital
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
    IF NOT (v_status = 'en_route' OR (v_status = 'reserved' AND v_travel_mode = 'self')) THEN
        RAISE EXCEPTION 'wrong_stage: mission % is %', p_mission_id, v_status USING ERRCODE = 'BR031';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM mission WHERE mission_id = p_mission_id AND arrival_code = btrim(p_code)) THEN
        RAISE EXCEPTION 'code_mismatch: that is not the arrival code on the donor''s phone'
              USING ERRCODE = 'BR032';
    END IF;
    UPDATE mission SET status = 'at_hospital' WHERE mission_id = p_mission_id
    RETURNING status INTO p_status;
END $$;

INSERT INTO schema_version (version) VALUES ('0010_optional_ride_mode') ON CONFLICT DO NOTHING;
