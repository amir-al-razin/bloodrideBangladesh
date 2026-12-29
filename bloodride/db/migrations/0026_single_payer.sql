-- 0026: one fare, one payer.
--
-- init_ride_payment refuses a mission already covered by a charity fund; sponsor_mission_fare
-- refuses a ride with a paid gateway payment and retires any pending checkout; confirm_ride_payment
-- refuses a paid callback after a fund covered the ride. Prevents charging both family and fund.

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
    v_payer    text;
    v_fare     int;
BEGIN
    SELECT fare_payer INTO v_payer
      FROM mission WHERE mission_id = p_mission_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF v_payer = 'charity_fund' THEN
        RAISE EXCEPTION 'already_sponsored: mission % fare is already covered by a charity fund', p_mission_id
              USING ERRCODE = 'BR042';
    END IF;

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
    v_current text;
    v_req_id  int;
BEGIN
    IF p_status IS NULL OR p_status NOT IN ('paid', 'failed', 'refunded') THEN
        RAISE EXCEPTION 'invalid_payment_status: % is not a payment status', p_status
              USING ERRCODE = 'BR052';
    END IF;

    SELECT status INTO v_current
      FROM ride_payment WHERE gateway_ref = p_gateway_ref
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'payment_not_found: %', p_gateway_ref USING ERRCODE = 'BR003';
    END IF;

    IF v_current = p_status THEN
        -- idempotent repeat of the same answer: nothing changes, the caller still gets the id
        SELECT rp.mission_id INTO p_mission_id
          FROM ride_payment rp WHERE rp.gateway_ref = p_gateway_ref;
        RETURN;
    END IF;
    IF p_status = 'paid' AND EXISTS (
        SELECT 1 FROM ride_payment rp JOIN mission m USING (mission_id)
         WHERE rp.gateway_ref = p_gateway_ref AND m.fare_payer = 'charity_fund'
    ) THEN
        RAISE EXCEPTION 'invalid_payment_status: this ride is already covered by a charity fund'
              USING ERRCODE = 'BR052';
    END IF;

    IF NOT (
           (v_current = 'pending' AND p_status IN ('paid', 'failed'))
        OR (v_current = 'paid' AND p_status = 'refunded')
    ) THEN
        RAISE EXCEPTION 'invalid_payment_status: cannot move a payment from % to %', v_current, p_status
              USING ERRCODE = 'BR052';
    END IF;

    UPDATE ride_payment
       SET status  = p_status,
           trx_id  = coalesce(nullif(btrim(p_trx_id), ''), trx_id),
           paid_at = CASE WHEN p_status = 'paid' THEN coalesce(paid_at, now()) ELSE paid_at END
     WHERE gateway_ref = p_gateway_ref
    RETURNING mission_id INTO p_mission_id;

    SELECT request_id INTO v_req_id FROM mission WHERE mission_id = p_mission_id;
    IF v_req_id IS NOT NULL THEN
        PERFORM pg_notify('live_board', v_req_id::text);
    END IF;
END $$;

CREATE OR REPLACE PROCEDURE sponsor_mission_fare(
    p_mission_id int,
    p_fund_id int,
    p_actor_id int,
    INOUT p_amount_bdt int DEFAULT NULL,
    INOUT p_new_balance int DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_payer   text;
    v_help    boolean;
    v_balance int;
    v_fare    int;
BEGIN
    SELECT m.fare_payer, r.needs_fare_help
      INTO v_payer, v_help
      FROM mission m JOIN blood_request r USING (request_id)
     WHERE m.mission_id = p_mission_id
       FOR UPDATE OF m;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF v_payer = 'charity_fund' THEN
        RAISE EXCEPTION 'already_sponsored: mission % fare is already covered', p_mission_id
              USING ERRCODE = 'BR042';
    END IF;
    IF NOT coalesce(v_help, false) THEN
        RAISE EXCEPTION 'fare_help_not_requested: the family did not ask a fund to cover mission %',
              p_mission_id USING ERRCODE = 'BR053';
    END IF;
    IF EXISTS (SELECT 1 FROM ride_payment
                WHERE mission_id = p_mission_id AND status = 'paid') THEN
        RAISE EXCEPTION 'already_paid: mission % fare is already paid', p_mission_id
              USING ERRCODE = 'BR044';
    END IF;
    -- A gateway checkout that has not completed yet is retired once the fund covers the ride,
    -- so a late callback cannot mark the same fare paid twice (pending -> failed is allowed).
    UPDATE ride_payment SET status = 'failed'
     WHERE mission_id = p_mission_id AND status = 'pending';

    SELECT coalesce(sum(quoted_fare_bdt), 0)::int INTO v_fare
      FROM trip WHERE mission_id = p_mission_id;
    IF v_fare <= 0 THEN
        SELECT coalesce(min_fare_bdt, 80) INTO v_fare
          FROM fare_rate ORDER BY effective_from DESC LIMIT 1;
        v_fare := coalesce(v_fare, 80);
    END IF;

    SELECT balance_bdt INTO v_balance
      FROM charity_fund WHERE fund_id = p_fund_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'fund_not_found: %', p_fund_id USING ERRCODE = 'BR003';
    END IF;
    IF v_balance < v_fare THEN
        RAISE EXCEPTION 'insufficient_funds: fund % has Tk % but mission needs Tk %',
              p_fund_id, v_balance, v_fare USING ERRCODE = 'BR041';
    END IF;

    UPDATE charity_fund
       SET balance_bdt = balance_bdt - v_fare
     WHERE fund_id = p_fund_id
    RETURNING balance_bdt INTO p_new_balance;

    INSERT INTO charity_ledger (fund_id, entry_type, amount_bdt, mission_id, note, created_by)
    VALUES (p_fund_id, 'ride_subsidy', v_fare, p_mission_id, 'Ride fare covered for family', p_actor_id);

    UPDATE mission
       SET fare_payer = 'charity_fund', subsidy_fund_id = p_fund_id
     WHERE mission_id = p_mission_id;

    p_amount_bdt := v_fare;
END $$;

INSERT INTO schema_version (version) VALUES ('0026_single_payer') ON CONFLICT DO NOTHING;
