-- Production hardening for the 1-hospital / 1-donor / 1-rider pilot (Wave 4A).
--
--   1. Phone verification, forced password change and password age on app_user
--   2. phone_otp: hashed one-time codes for verify_phone / login / password_reset
--   3. device_push_token: Android, iOS and web push registrations (FCM + Web Push)
--   4. Database-owned rules for OTP issuing, OTP checking and password changes
--   5. Minimum grants for the app roles (the OTP table is server-side only)
--
-- Every statement is re-runnable: building a database twice, or running this file against a
-- database that already has it, must not fail. schema_version records the file at the end.
-- Owner: see docs/packages.json

-- ---------------------------------------------------------------
-- 1. app_user: was this number proven, and is this password still the one we gave them?
--      phone_verified_at      null until an OTP for this number was checked
--      must_change_password   true only for accounts handed a shared/default password
--      password_changed_at    when the person last set their own password
-- Existing rows keep the defaults, so the seeded demo logins still work unchanged.
-- ---------------------------------------------------------------
ALTER TABLE app_user
  ADD COLUMN IF NOT EXISTS phone_verified_at    timestamptz,
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS password_changed_at  timestamptz;

CREATE INDEX IF NOT EXISTS app_user_phone_verified_idx
    ON app_user (user_id)
    WHERE phone_verified_at IS NOT NULL;

-- ---------------------------------------------------------------
-- 2. phone_otp: the code is never stored, only its SHA-256 hex digest. One row per request.
--    attempts/max_attempts is the lockout; expires_at is the 5-minute life; consumed_at makes a
--    code single-use. A new request after the cooldown is a new row, never an edit.
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS phone_otp (
    otp_id       bigserial PRIMARY KEY,
    phone        text NOT NULL CHECK (phone ~ '^01[3-9][0-9]{8}$'),
    purpose      text NOT NULL CHECK (purpose IN ('verify_phone', 'login', 'password_reset')),
    code_hash    text NOT NULL,                       -- sha256 hex of the 6-digit code
    attempts     int NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts int NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
    expires_at   timestamptz NOT NULL,
    consumed_at  timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS phone_otp_phone_purpose_created_idx
    ON phone_otp (phone, purpose, created_at DESC);

-- ---------------------------------------------------------------
-- 3. device_push_token: what the Android app, the iOS app and the browser registered.
--    One row per token, so a reinstall updates last_seen_at instead of piling up rows.
--    app_flavor says which experience the token belongs to (donor, rider, staff, ops).
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS device_push_token (
    token_id     bigserial PRIMARY KEY,
    user_id      int NOT NULL REFERENCES app_user ON DELETE CASCADE,
    platform     text NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
    token        text NOT NULL UNIQUE,
    app_flavor   text NOT NULL DEFAULT 'donor'
                 CHECK (app_flavor IN ('donor', 'rider', 'staff', 'ops')),
    is_active    boolean NOT NULL DEFAULT true,
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS device_push_token_user_active_idx
    ON device_push_token (user_id, is_active);

-- ---------------------------------------------------------------
-- 4. The rules, in the database, where a second page cannot forget them.
--    Named errors: BR048 phone_not_verified  BR050 wrong_password  BR051 weak_password
-- ---------------------------------------------------------------

-- issue_phone_otp: store the hash, enforce the resend cooldown, drop yesterday's rows.
-- retry_after > 0 means "too soon, wait this many seconds"; otp_id is null in that case.
CREATE OR REPLACE FUNCTION issue_phone_otp(
    p_phone text,
    p_purpose text,
    p_code_hash text,
    p_ttl_seconds int DEFAULT 300,
    p_cooldown_seconds int DEFAULT 60)
RETURNS TABLE (otp_id bigint, expires_at timestamptz, retry_after int)
LANGUAGE plpgsql AS $$
DECLARE
    v_last timestamptz;
    v_wait int := 0;
    v_id   bigint;
    v_exp  timestamptz;
BEGIN
    IF p_ttl_seconds IS NULL OR p_ttl_seconds <= 0 THEN
        RAISE EXCEPTION 'bad_otp_ttl: %', p_ttl_seconds USING ERRCODE = '22023';
    END IF;

    IF coalesce(p_cooldown_seconds, 0) > 0 THEN
        SELECT max(created_at) INTO v_last
          FROM phone_otp WHERE phone = p_phone AND purpose = p_purpose;
        IF v_last IS NOT NULL THEN
            v_wait := ceil(extract(epoch FROM (
                v_last + make_interval(secs => p_cooldown_seconds) - now())))::int;
        END IF;
    END IF;
    IF v_wait > 0 THEN
        RETURN QUERY SELECT NULL::bigint, NULL::timestamptz, v_wait;
        RETURN;
    END IF;

    -- keep the table small: a code older than a day can never be used again
    DELETE FROM phone_otp
     WHERE phone = p_phone AND purpose = p_purpose
       AND created_at < now() - interval '1 day';

    INSERT INTO phone_otp (phone, purpose, code_hash, expires_at)
    VALUES (p_phone, p_purpose, lower(btrim(p_code_hash)),
            now() + make_interval(secs => p_ttl_seconds))
    RETURNING phone_otp.otp_id, phone_otp.expires_at INTO v_id, v_exp;

    RETURN QUERY SELECT v_id, v_exp, 0;
END $$;

-- verify_phone_otp: the newest live code for this phone and purpose.
--   verified = the hash matched (the row is then consumed, and the user is marked verified)
--   locked   = five wrong attempts; the code cannot be used again, request a new one
--   attempts = wrong attempts counted on this row
CREATE OR REPLACE FUNCTION verify_phone_otp(p_phone text, p_purpose text, p_code_hash text)
RETURNS TABLE (verified boolean, locked boolean, attempts int, user_id int)
LANGUAGE plpgsql AS $$
DECLARE
    v_otp phone_otp%ROWTYPE;
    v_uid int;
BEGIN
    SELECT u.user_id INTO v_uid FROM app_user u WHERE u.phone = p_phone;

    SELECT * INTO v_otp
      FROM phone_otp
     WHERE phone = p_phone
       AND purpose = p_purpose
       AND consumed_at IS NULL
       AND expires_at > now()
     ORDER BY created_at DESC
     LIMIT 1
       FOR UPDATE;

    IF NOT FOUND THEN
        RETURN QUERY SELECT false, false, 0, v_uid;
        RETURN;
    END IF;

    IF v_otp.attempts >= v_otp.max_attempts THEN
        RETURN QUERY SELECT false, true, v_otp.attempts, v_uid;
        RETURN;
    END IF;

    IF lower(btrim(v_otp.code_hash)) = lower(btrim(coalesce(p_code_hash, ''))) THEN
        UPDATE phone_otp SET consumed_at = now() WHERE otp_id = v_otp.otp_id;
        IF v_uid IS NOT NULL THEN
            UPDATE app_user
               SET phone_verified_at = coalesce(app_user.phone_verified_at, now())
             WHERE app_user.user_id = v_uid;
        END IF;
        RETURN QUERY SELECT true, false, v_otp.attempts, v_uid;
        RETURN;
    END IF;

    UPDATE phone_otp SET attempts = phone_otp.attempts + 1 WHERE otp_id = v_otp.otp_id;
    RETURN QUERY SELECT false, (v_otp.attempts + 1 >= v_otp.max_attempts),
                        v_otp.attempts + 1, v_uid;
END $$;

-- start_otp_session: a verified phone number is a credential. Same 30-day session as a password.
CREATE OR REPLACE FUNCTION start_otp_session(p_phone text)
RETURNS TABLE (token text, user_id int, account_type text)
LANGUAGE plpgsql AS $$
DECLARE
    v_user app_user%ROWTYPE;
BEGIN
    SELECT * INTO v_user FROM app_user u WHERE u.phone = p_phone;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'bad_login: no account for %', p_phone USING ERRCODE = 'BR013';
    END IF;
    IF v_user.is_blocked THEN
        RAISE EXCEPTION 'phone_blocked: %', p_phone USING ERRCODE = 'BR015';
    END IF;
    IF v_user.phone_verified_at IS NULL THEN
        RAISE EXCEPTION 'phone_not_verified: % must verify the number first', p_phone
              USING ERRCODE = 'BR048';
    END IF;
    DELETE FROM user_session s WHERE s.user_id = v_user.user_id AND s.expires_at < now();
    RETURN QUERY
    INSERT INTO user_session (user_id) VALUES (v_user.user_id)
    RETURNING user_session.token, user_session.user_id, v_user.account_type;
END $$;

-- change_password: current password checked here, defaults refused here, sessions kept.
CREATE OR REPLACE FUNCTION change_password(
    p_user_id int,
    p_current_password text,
    p_new_password text)
RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
    v_user app_user%ROWTYPE;
BEGIN
    SELECT * INTO v_user FROM app_user u WHERE u.user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'user_not_found: %', p_user_id USING ERRCODE = 'BR003';
    END IF;
    IF v_user.password_hash IS NULL
       OR v_user.password_hash <> crypt(coalesce(p_current_password, ''), v_user.password_hash) THEN
        RAISE EXCEPTION 'wrong_password: the current password is not correct' USING ERRCODE = 'BR050';
    END IF;
    IF p_new_password IS NULL OR length(p_new_password) < 8 THEN
        RAISE EXCEPTION 'weak_password: use at least 8 characters' USING ERRCODE = 'BR051';
    END IF;
    IF lower(btrim(p_new_password)) IN ('bloodride123', 'sprint2-login', 'password', '12345678')
       OR p_new_password = p_current_password THEN
        RAISE EXCEPTION 'weak_password: choose a password that is not a shared demo password'
              USING ERRCODE = 'BR051';
    END IF;

    UPDATE app_user
       SET password_hash      = crypt(p_new_password, gen_salt('bf')),
           must_change_password = false,
           password_changed_at  = now()
     WHERE user_id = p_user_id;
    RETURN true;
END $$;

-- ---------------------------------------------------------------
-- 5. Grants. The API connects as the owner; these are for the roles in roles.sql.
--    device_push_token is per-person data, so the roles get row-level security on it.
--    phone_otp is deliberately granted to nobody: codes are issued and checked by the server.
-- ---------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO bloodride_donor, bloodride_rider, bloodride_staff, bloodride_ops;
GRANT SELECT, INSERT, UPDATE ON device_push_token
    TO bloodride_donor, bloodride_rider, bloodride_staff;
GRANT SELECT ON device_push_token TO bloodride_ops;
GRANT USAGE, SELECT ON SEQUENCE device_push_token_token_id_seq
    TO bloodride_donor, bloodride_rider, bloodride_staff;

ALTER TABLE device_push_token ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS device_push_token_own ON device_push_token;
CREATE POLICY device_push_token_own ON device_push_token
    FOR ALL TO bloodride_donor, bloodride_rider, bloodride_staff
    USING (user_id = current_uid())
    WITH CHECK (user_id = current_uid());

DROP POLICY IF EXISTS ops_sees_all_device_push_token ON device_push_token;
CREATE POLICY ops_sees_all_device_push_token ON device_push_token
    FOR SELECT TO bloodride_ops USING (true);

INSERT INTO schema_version (version)
VALUES ('0016_production_pilot_hardening')
ON CONFLICT DO NOTHING;
