-- Once a mission closes (completed, cancelled, or failed_screening), its single-use
-- four-digit arrival_code has no further purpose at the blood bank counter and must not
-- linger on closed donor/rider records. Enforcing this in PostgreSQL guarantees every
-- close path (record_outcome, drop-off, or cancellation) clears arrival_code together.
CREATE OR REPLACE FUNCTION clear_arrival_code_on_close() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status IN ('completed', 'cancelled', 'failed_screening') THEN
        NEW.arrival_code := NULL;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_clear_arrival_code_on_close ON mission;
CREATE TRIGGER trg_clear_arrival_code_on_close
    BEFORE UPDATE OF status ON mission
    FOR EACH ROW EXECUTE FUNCTION clear_arrival_code_on_close();

UPDATE mission
   SET arrival_code = NULL
 WHERE status IN ('completed', 'cancelled', 'failed_screening')
   AND arrival_code IS NOT NULL;

INSERT INTO schema_version (version) VALUES ('0003_clear_arrival_code_on_close') ON CONFLICT DO NOTHING;
