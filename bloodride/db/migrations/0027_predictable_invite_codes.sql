-- 0027: stop predictable seeded invite codes.
--
-- seed.sql (frozen) still writes JOIN-<4 hex of md5(name)> and FAMILY-<same>, which anyone can
-- compute from the public circle list. A BEFORE INSERT trigger replaces exactly that shape with a
-- random 8-hex code; leader-generated BR- codes and explicit pilot codes are unchanged.
CREATE OR REPLACE FUNCTION replace_predictable_invite_code() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.code ~ '^(JOIN|FAMILY)-[0-9A-F]{4}$' THEN
        NEW.code := CASE WHEN NEW.kind = 'family' THEN 'FAMILY-' ELSE 'JOIN-' END
                   || upper(encode(gen_random_bytes(4), 'hex'));
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_replace_predictable_invite_code ON community_invite;
CREATE TRIGGER trg_replace_predictable_invite_code
    BEFORE INSERT ON community_invite
    FOR EACH ROW EXECUTE FUNCTION replace_predictable_invite_code();

INSERT INTO schema_version (version) VALUES ('0027_predictable_invite_codes') ON CONFLICT DO NOTHING;
