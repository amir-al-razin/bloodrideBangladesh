-- Campus blood-club charity funds for families who cannot afford the rider's fare.
-- Ledger is append-only (same rule as payout_entry): contributions and ride subsidies are never edited or deleted.
CREATE TABLE IF NOT EXISTS charity_fund (
    fund_id      serial PRIMARY KEY,
    community_id int REFERENCES community,
    name         text NOT NULL UNIQUE,
    balance_bdt  int NOT NULL DEFAULT 0 CHECK (balance_bdt >= 0),
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS charity_ledger (
    entry_id    serial PRIMARY KEY,
    fund_id     int NOT NULL REFERENCES charity_fund,
    entry_type  text NOT NULL CHECK (entry_type IN ('contribution', 'ride_subsidy')),
    amount_bdt  int NOT NULL CHECK (amount_bdt > 0),
    mission_id  int REFERENCES mission,
    note        text,
    created_by  int REFERENCES app_user,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION charity_ledger_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'ledger_immutable: charity_ledger entries cannot be modified or deleted'
          USING ERRCODE = 'BR040';
END $$;

DROP TRIGGER IF EXISTS trg_charity_ledger_immutable ON charity_ledger;
CREATE TRIGGER trg_charity_ledger_immutable
    BEFORE UPDATE OR DELETE ON charity_ledger
    FOR EACH ROW EXECUTE FUNCTION charity_ledger_append_only();

ALTER TABLE blood_request
  ADD COLUMN IF NOT EXISTS needs_fare_help boolean NOT NULL DEFAULT false;

ALTER TABLE mission
  ADD COLUMN IF NOT EXISTS fare_payer text NOT NULL DEFAULT 'family'
      CHECK (fare_payer IN ('family', 'charity_fund')),
  ADD COLUMN IF NOT EXISTS subsidy_fund_id int REFERENCES charity_fund;

CREATE OR REPLACE PROCEDURE contribute_charity_fund(
    p_fund_id int,
    p_amount_bdt int,
    p_actor_id int,
    p_note text DEFAULT NULL,
    INOUT p_new_balance int DEFAULT NULL)
LANGUAGE plpgsql AS $$
BEGIN
    IF p_amount_bdt IS NULL OR p_amount_bdt <= 0 THEN
        RAISE EXCEPTION 'bad_amount: contribution must be positive' USING ERRCODE = 'BR043';
    END IF;
    UPDATE charity_fund
       SET balance_bdt = balance_bdt + p_amount_bdt
     WHERE fund_id = p_fund_id
    RETURNING balance_bdt INTO p_new_balance;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'fund_not_found: %', p_fund_id USING ERRCODE = 'BR003';
    END IF;
    INSERT INTO charity_ledger (fund_id, entry_type, amount_bdt, note, created_by)
    VALUES (p_fund_id, 'contribution', p_amount_bdt, p_note, p_actor_id);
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
    v_balance int;
    v_fare    int;
BEGIN
    SELECT fare_payer INTO v_payer
      FROM mission WHERE mission_id = p_mission_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'mission_not_found: %', p_mission_id USING ERRCODE = 'BR021';
    END IF;
    IF v_payer = 'charity_fund' THEN
        RAISE EXCEPTION 'already_sponsored: mission % fare is already covered', p_mission_id
              USING ERRCODE = 'BR042';
    END IF;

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

-- Seed campus blood club funds (works both before and after seed.sql).
INSERT INTO charity_fund (community_id, name, balance_bdt)
SELECT c.community_id, v.fund_name, 5000
  FROM (VALUES
    ('Islamic University of Technology', 'IUT Blood Club Charity Fund'),
    ('Badhan Central',                   'Badhan Central Charity Fund'),
    ('Sandhani',                         'Sandhani Charity Fund')
  ) AS v(comm_name, fund_name)
  LEFT JOIN community c ON c.name = v.comm_name
ON CONFLICT (name) DO NOTHING;

INSERT INTO schema_version (version) VALUES ('0009_charity_fund') ON CONFLICT DO NOTHING;
