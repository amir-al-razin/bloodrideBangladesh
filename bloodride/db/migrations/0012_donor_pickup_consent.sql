-- Donor pickup location consent: hidden from riders until the donor explicitly consents
-- AND a rider is assigned, and automatically hidden again once pickup_at is confirmed.
ALTER TABLE mission
  ADD COLUMN IF NOT EXISTS pickup_location   geography(Point, 4326),
  ADD COLUMN IF NOT EXISTS pickup_consent_at timestamptz;

CREATE OR REPLACE PROCEDURE share_pickup_location(
    p_mission_id int,
    p_donor_id int,
    p_lat double precision,
    p_lng double precision)
LANGUAGE plpgsql AS $$
DECLARE
    v_status    text;
    v_pickup_at timestamptz;
BEGIN
    SELECT status, pickup_at INTO v_status, v_pickup_at
      FROM mission
     WHERE mission_id = p_mission_id AND donor_id = p_donor_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF v_status NOT IN ('reserved', 'en_route') OR v_pickup_at IS NOT NULL THEN
        RAISE EXCEPTION 'wrong_stage: pickup location can only be shared before pickup'
              USING ERRCODE = 'BR031';
    END IF;

    UPDATE mission
       SET pickup_location   = ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
           pickup_consent_at = now()
     WHERE mission_id = p_mission_id;

    PERFORM pg_notify('live_board', request_id::text) FROM mission WHERE mission_id = p_mission_id;
END $$;

INSERT INTO schema_version (version) VALUES ('0012_donor_pickup_consent') ON CONFLICT DO NOTHING;
