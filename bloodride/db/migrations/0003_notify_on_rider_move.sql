-- A rider moving is the one event a family watches in real time, and it was the only one that did not
-- notify anyone: the page had to poll for it, while "donor accepted" arrived instantly. This makes the
-- dot ride the same stream as everything else.

CREATE OR REPLACE FUNCTION notify_rider_moved() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    r record;
BEGIN
    IF NEW.last_location IS NOT DISTINCT FROM OLD.last_location THEN
        RETURN NULL;                       -- nothing moved
    END IF;
    FOR r IN SELECT m.request_id
               FROM mission m
              WHERE m.rider_id = NEW.user_id
                AND m.status IN ('en_route', 'at_hospital', 'resting', 'returning') LOOP
        PERFORM pg_notify('live_board', r.request_id::text);
    END LOOP;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_notify_rider_moved ON rider;
CREATE TRIGGER trg_notify_rider_moved
    AFTER UPDATE OF last_location ON rider
    FOR EACH ROW EXECUTE FUNCTION notify_rider_moved();

INSERT INTO schema_version (version) VALUES ('0003_notify_on_rider_move') ON CONFLICT DO NOTHING;
