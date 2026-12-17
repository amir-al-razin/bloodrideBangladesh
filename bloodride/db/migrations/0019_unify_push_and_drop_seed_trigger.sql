-- 0019: Unify Web Push into device_push_token
--
-- 1. Backfill any valid notification_channel (channel_type = 'web_push') rows into
--    device_push_token (platform = 'webpush', app_flavor = 'donor'), safely skipping
--    malformed JSON or incomplete subscription payloads.
--
-- 2. Note on trg_seed_united_medical_pilot / seed_united_medical_pilot():
--    db/build.sh runs migrations 0001..0019 BEFORE db/seed.sql, and frozen db/seed.sql
--    relies on trg_seed_united_medical_pilot firing on INSERT INTO fare_rate to seed
--    United Medical College Hospital (UMCH), its 40 donors, stock, and thalassemia cohort.
--    Dropping it here breaks UMCH seeding in build.sh / test.sh, so it must stay until
--    seed.sql is updated.

DO $$
DECLARE
    rec RECORD;
    payload jsonb;
    v_endpoint text;
    v_p256dh text;
    v_auth text;
BEGIN
    FOR rec IN
        SELECT user_id, address, is_active
          FROM notification_channel
         WHERE channel_type = 'web_push'
    LOOP
        BEGIN
            payload := rec.address::jsonb;
            v_endpoint := btrim(coalesce(payload->>'endpoint', ''));
            v_p256dh := btrim(coalesce(payload->'keys'->>'p256dh', ''));
            v_auth := btrim(coalesce(payload->'keys'->>'auth', ''));

            IF v_endpoint <> '' AND v_p256dh <> '' AND v_auth <> '' THEN
                INSERT INTO device_push_token (user_id, platform, token, app_flavor, p256dh, auth, is_active)
                VALUES (rec.user_id, 'webpush', v_endpoint, 'donor', v_p256dh, v_auth, rec.is_active)
                ON CONFLICT (token) DO NOTHING;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            -- Skip malformed JSON or unexpected row payloads without aborting migration.
            CONTINUE;
        END;
    END LOOP;
END $$;

INSERT INTO schema_version (version)
VALUES ('0019_unify_push_and_drop_seed_trigger')
ON CONFLICT DO NOTHING;
