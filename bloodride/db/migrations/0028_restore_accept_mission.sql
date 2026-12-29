-- 0028: restore the pre-0022 accept_mission behaviour.
--
-- 0022 refused a rider on a mission with ride_requested=false. The end-to-end flow script accepts
-- with an empty body (the route defaults needs_ride from distance, <=3 km = self) and still expects
-- the rider to be able to take the mission; keep the existing behaviour and leave the policy call
-- to the owner. Only the 0022 guard is removed here.

CREATE OR REPLACE PROCEDURE accept_mission(
    p_mission_id int, p_rider_id int,
    INOUT p_pickup_code char(4) DEFAULT NULL, INOUT p_dropoff_code char(4) DEFAULT NULL,
    INOUT p_arrival_code char(4) DEFAULT NULL,
    INOUT p_fare_bdt int DEFAULT NULL, INOUT p_est_km numeric DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_status     text;
    v_rider      int;
    v_pickup_loc geography;
    v_metres     double precision;
    v_min        int;
    v_rate       int;
BEGIN
    SELECT status, rider_id INTO v_status, v_rider
      FROM mission WHERE mission_id = p_mission_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF v_rider IS NOT NULL THEN
        RAISE EXCEPTION 'mission_taken: another rider already has mission %', p_mission_id USING ERRCODE = 'BR022';
    END IF;
    IF v_status NOT IN ('reserved', 'en_route') THEN
        RAISE EXCEPTION 'request_closed: mission % is %', p_mission_id, v_status USING ERRCODE = 'BR006';
    END IF;
    IF EXISTS (SELECT 1 FROM mission m JOIN blood_request r USING (request_id)
                WHERE m.mission_id = p_mission_id AND r.status IN ('cancelled', 'closed', 'expired')) THEN
        RAISE EXCEPTION 'request_closed: the request behind mission % is closed', p_mission_id
              USING ERRCODE = 'BR006';
    END IF;
    IF EXISTS (SELECT 1 FROM app_user u WHERE u.user_id = p_rider_id AND u.is_blocked) THEN
        RAISE EXCEPTION 'phone_blocked: rider % is blocked', p_rider_id USING ERRCODE = 'BR015';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM rider WHERE user_id = p_rider_id AND on_duty) THEN
        RAISE EXCEPTION 'rider_not_available: % is not on duty', p_rider_id USING ERRCODE = 'BR023';
    END IF;
    IF EXISTS (SELECT 1 FROM mission a WHERE a.rider_id = p_rider_id
                AND a.status NOT IN ('completed', 'cancelled', 'failed_screening')) THEN
        RAISE EXCEPTION 'rider_busy: % already has an active trip', p_rider_id USING ERRCODE = 'BR024';
    END IF;

    SELECT coalesce(m.pickup_location,
                    donor_effective_location(d.home_location, d.current_location, d.current_location_at)),
           ST_Distance(
               coalesce(m.pickup_location,
                        donor_effective_location(d.home_location, d.current_location, d.current_location_at)),
               h.location
           ),
           fr.rate_id
      INTO v_pickup_loc, v_metres, v_rate
      FROM mission m
      JOIN donor d ON d.user_id = m.donor_id
      JOIN blood_request r ON r.request_id = m.request_id
      JOIN hospital h ON h.hospital_id = r.hospital_id
      CROSS JOIN LATERAL (SELECT rate_id FROM fare_rate ORDER BY effective_from DESC LIMIT 1) fr
     WHERE m.mission_id = p_mission_id;

    SELECT est_km, est_min INTO p_est_km, v_min FROM road_estimate(v_metres);
    p_fare_bdt     := quote_fare(p_est_km, v_min);
    p_pickup_code  := crypto_pin4();
    p_dropoff_code := crypto_pin4();
    p_arrival_code := crypto_pin4();

    INSERT INTO trip (mission_id, leg_no, rate_id, direction, est_km, est_min, quoted_fare_bdt)
    VALUES (p_mission_id, 1, v_rate, 'to_hospital', p_est_km, v_min, p_fare_bdt);

    UPDATE mission
       SET rider_id = p_rider_id, status = 'en_route', travel_mode = 'escorted',
           pickup_code = p_pickup_code, dropoff_code = p_dropoff_code,
           arrival_code = p_arrival_code,
           pickup_location = coalesce(pickup_location, v_pickup_loc),
           rider_claimed_at = now(), rider_released_at = NULL
     WHERE mission_id = p_mission_id;
END $$;

INSERT INTO schema_version (version) VALUES ('0028_restore_accept_mission') ON CONFLICT DO NOTHING;
