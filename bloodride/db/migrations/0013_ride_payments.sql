-- Pluggable ride payment tracking (sandbox simulator -> drop-in bKash / SSLCommerz).
-- Every family payment or campus charity sponsorship is recorded with its gateway reference and trx_id.
CREATE TABLE IF NOT EXISTS ride_payment (
    payment_id  serial PRIMARY KEY,
    mission_id  int NOT NULL UNIQUE REFERENCES mission ON DELETE CASCADE,
    amount_bdt  int NOT NULL CHECK (amount_bdt > 0),
    provider    text NOT NULL CHECK (provider IN ('sandbox', 'bkash', 'sslcommerz', 'charity_fund')),
    method      text NOT NULL CHECK (method IN ('bkash', 'card', 'nagad', 'charity_fund')),
    status      text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
    gateway_ref text NOT NULL UNIQUE,
    trx_id      text,
    paid_at     timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE PROCEDURE init_ride_payment(
    p_mission_id int,
    p_provider text,
    p_method text,
    p_gateway_ref text,
    INOUT p_payment_id int DEFAULT NULL,
    INOUT p_amount_bdt int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_existing text;
    v_fare     int;
BEGIN
    SELECT status INTO v_existing
      FROM ride_payment WHERE mission_id = p_mission_id FOR UPDATE;
    IF v_existing = 'paid' THEN
        RAISE EXCEPTION 'already_paid: mission % fare is already paid', p_mission_id
              USING ERRCODE = 'BR044';
    END IF;

    SELECT coalesce(sum(quoted_fare_bdt), 0)::int INTO v_fare
      FROM trip WHERE mission_id = p_mission_id;
    IF v_fare <= 0 THEN
        SELECT coalesce(min_fare_bdt, 80) INTO v_fare
          FROM fare_rate ORDER BY effective_from DESC LIMIT 1;
        v_fare := coalesce(v_fare, 80);
    END IF;

    INSERT INTO ride_payment (mission_id, amount_bdt, provider, method, status, gateway_ref)
    VALUES (p_mission_id, v_fare, p_provider, p_method, 'pending', p_gateway_ref)
    ON CONFLICT (mission_id) DO UPDATE
       SET amount_bdt  = EXCLUDED.amount_bdt,
           provider    = EXCLUDED.provider,
           method      = EXCLUDED.method,
           status      = 'pending',
           gateway_ref = EXCLUDED.gateway_ref,
           trx_id      = NULL,
           paid_at     = NULL
    RETURNING payment_id, amount_bdt INTO p_payment_id, p_amount_bdt;
END $$;

CREATE OR REPLACE PROCEDURE confirm_ride_payment(
    p_gateway_ref text,
    p_trx_id text,
    p_status text,
    INOUT p_mission_id int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_req_id int;
BEGIN
    IF p_status NOT IN ('paid', 'failed', 'refunded') THEN
        RAISE EXCEPTION 'bad_payment_status: %', p_status USING ERRCODE = 'BR045';
    END IF;

    UPDATE ride_payment
       SET status  = p_status,
           trx_id  = coalesce(nullif(btrim(p_trx_id), ''), trx_id),
           paid_at = CASE WHEN p_status = 'paid' THEN coalesce(paid_at, now()) ELSE paid_at END
     WHERE gateway_ref = p_gateway_ref
    RETURNING mission_id INTO p_mission_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'payment_not_found: %', p_gateway_ref USING ERRCODE = 'BR003';
    END IF;

    SELECT request_id INTO v_req_id FROM mission WHERE mission_id = p_mission_id;
    IF v_req_id IS NOT NULL THEN
        PERFORM pg_notify('live_board', v_req_id::text);
    END IF;
END $$;

INSERT INTO schema_version (version) VALUES ('0013_ride_payments') ON CONFLICT DO NOTHING;
