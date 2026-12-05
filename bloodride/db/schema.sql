-- BloodRide schema. The 16 of Team15_ERD.pdf (21 Nov 2026), plus hospital_staff + user_session (24 Nov),
-- plus phase 1 (1 Dec): community, community_member, community_invite, referral, health_question,
-- health_verdict, message. The contact_reveal table and donor.listed_for_reveal are gone: a donor's
-- number is never shown to anyone (docs/DECISIONS.md, 1 Dec).
-- Owner: Saa'd. Run through db/build.sql.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- crypt() for password hashes

-- ---------- people
-- A community is a circle of people who can vouch for each other before anyone speaks:
-- a university, a neighbourhood, a blood club. Round 0 of the alert goes here first.
CREATE TABLE community (
    community_id serial PRIMARY KEY,
    name         text NOT NULL UNIQUE,
    kind         text NOT NULL DEFAULT 'institution'
                 CHECK (kind IN ('institution', 'area', 'club')),
    location     geography(Point, 4326),
    join_policy  text NOT NULL DEFAULT 'invite'
                 CHECK (join_policy IN ('invite', 'email', 'open')),
    email_domain text,                                   -- for join_policy = 'email', e.g. iut-dhaka.edu
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app_user (
    user_id       serial PRIMARY KEY,
    community_id  int REFERENCES community,                    -- null if they are not in a circle
    full_name     text NOT NULL,
    phone         text NOT NULL UNIQUE CHECK (phone ~ '^01[3-9][0-9]{8}$'),
    password_hash text,                                        -- null for guests
    account_type  text NOT NULL DEFAULT 'member'
                  CHECK (account_type IN ('guest', 'member', 'staff', 'admin', 'leader')),
    is_blocked    boolean NOT NULL DEFAULT false,              -- admin blocked this number (fake requests)
    created_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT guest_has_no_password CHECK ((account_type = 'guest') = (password_hash IS NULL))
);

-- membership has to be proven, or anyone could claim to be from IUT
CREATE TABLE community_member (
    community_id int NOT NULL REFERENCES community ON DELETE CASCADE,
    user_id      int NOT NULL REFERENCES app_user ON DELETE CASCADE,
    proven_by    text NOT NULL CHECK (proven_by IN ('invite_code', 'email_domain', 'leader')),
    joined_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (community_id, user_id)
);

-- one short code a human can type. kind 'member' joins the circle, 'family' lets a family aim a request
CREATE TABLE community_invite (
    code         text PRIMARY KEY,
    community_id int NOT NULL REFERENCES community ON DELETE CASCADE,
    created_by   int REFERENCES app_user,
    kind         text NOT NULL DEFAULT 'member' CHECK (kind IN ('member', 'family')),
    uses_left    int CHECK (uses_left IS NULL OR uses_left >= 0),  -- null = unlimited, 0 = used up
    expires_at   timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);

-- referral: one inviter per person. The inviter is told "joined", never whether they donated (health).
CREATE TABLE referral (
    invitee_id int PRIMARY KEY REFERENCES app_user ON DELETE CASCADE,
    inviter_id int NOT NULL REFERENCES app_user ON DELETE CASCADE,
    community_id int REFERENCES community ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT no_self_referral CHECK (invitee_id <> inviter_id)
);

CREATE TABLE donor (
    user_id            int PRIMARY KEY REFERENCES app_user ON DELETE CASCADE,
    blood_group        text NOT NULL CHECK (blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
    home_location      geography(Point, 4326) NOT NULL,
    is_available       boolean NOT NULL DEFAULT true,
    next_eligible_date date,                                   -- derived: set only by trg_set_next_eligible
    -- What the donor agreed to, not what we would like. Enforced by the search, not by the page.
    quiet_hours     text CHECK (quiet_hours IS NULL OR quiet_hours ~ '^[0-2][0-9]:[0-5][0-9]-[0-2][0-9]:[0-5][0-9]$'),
    max_km          numeric(4, 1) NOT NULL DEFAULT 15 CHECK (max_km BETWEEN 1 AND 60),
    alerts_per_week int NOT NULL DEFAULT 6 CHECK (alerts_per_week BETWEEN 1 AND 50)
);

-- The health questionnaire is table-driven, so the rules can be checked against a real blood bank form
-- without touching code. block_days null means a permanent refusal.
CREATE TABLE health_question (
    q_key      text PRIMARY KEY,
    question   text NOT NULL,
    block_days int,                                             -- null = permanent
    active     boolean NOT NULL DEFAULT true,
    sort       int NOT NULL DEFAULT 0
);

-- ONLY the verdict is stored. There is deliberately no column that could hold an answer:
-- a copy of this database cannot expose anyone's disease (docs/DECISIONS.md, 1 Dec).
CREATE TABLE health_verdict (
    donor_id    int PRIMARY KEY REFERENCES donor ON DELETE CASCADE,
    verdict     text NOT NULL CHECK (verdict IN ('can_donate', 'wait', 'cannot')),
    wait_until  date,                                            -- for 'wait': the day they may try again
    valid_until date,                                            -- ask again after this date
    decided_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT wait_has_date CHECK (verdict <> 'wait' OR wait_until IS NOT NULL)
);

CREATE TABLE rider (
    user_id     int PRIMARY KEY REFERENCES app_user ON DELETE CASCADE,
    rider_type  text NOT NULL DEFAULT 'volunteer' CHECK (rider_type IN ('volunteer', 'assigned')),
    licence_no  text NOT NULL UNIQUE,
    plate_no    text NOT NULL UNIQUE,
    on_duty     boolean NOT NULL DEFAULT false,
    -- the rider's phone says where it is while a trip is open, and only then
    last_location geography(Point, 4326),
    location_at  timestamptz
);

CREATE TABLE notification_channel (
    channel_id   serial PRIMARY KEY,
    user_id      int NOT NULL REFERENCES app_user ON DELETE CASCADE,
    channel_type text NOT NULL CHECK (channel_type IN ('web_push', 'telegram')),
    address      text NOT NULL,                                -- push subscription JSON or Telegram chat id
    is_active    boolean NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, channel_type, address)
);

-- a signed-in browser: the cookie holds the token
CREATE TABLE user_session (
    token      text PRIMARY KEY DEFAULT encode(gen_random_bytes(32), 'hex'),
    user_id    int NOT NULL REFERENCES app_user ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days'
);

-- ---------- requests
CREATE TABLE hospital (
    hospital_id serial PRIMARY KEY,
    name        text NOT NULL,
    address     text,
    location    geography(Point, 4326) NOT NULL
);

-- blood-bank or ward staff who approve requests for their hospital
CREATE TABLE hospital_staff (
    user_id     int PRIMARY KEY REFERENCES app_user ON DELETE CASCADE,
    hospital_id int NOT NULL REFERENCES hospital,
    desk        text NOT NULL DEFAULT 'blood bank'
);

CREATE TABLE requisition_slip (
    slip_id       serial PRIMARY KEY,
    image_path    text NOT NULL,
    image_hash    text NOT NULL UNIQUE,                        -- the same slip cannot be used twice
    doctor_name   text,                                        -- read by OCR
    doctor_reg_no text,                                        -- read by OCR
    issued_on     date,                                        -- read by OCR
    check_status  text NOT NULL DEFAULT 'needs_review'
                  CHECK (check_status IN ('auto_verified', 'needs_review', 'verified', 'rejected')),
    reviewed_by   int REFERENCES app_user,                     -- admin; null if auto
    reviewed_at   timestamptz,
    CONSTRAINT review_pair CHECK ((reviewed_by IS NULL) = (reviewed_at IS NULL))
);

CREATE TABLE blood_request (
    request_id     serial PRIMARY KEY,
    slip_id        int NOT NULL UNIQUE REFERENCES requisition_slip,   -- one slip, one request
    hospital_id    int NOT NULL REFERENCES hospital,
    requester_id   int NOT NULL REFERENCES app_user,                  -- member or guest
    blood_group    text NOT NULL CHECK (blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
    bags_needed    int NOT NULL CHECK (bags_needed BETWEEN 1 AND 10),
    urgency        text NOT NULL CHECK (urgency IN ('emergency', 'urgent', 'scheduled')),
    needed_by      timestamptz NOT NULL,
    tracking_token text NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
    status         text NOT NULL DEFAULT 'open'
                   CHECK (status IN ('open', 'searching', 'filled', 'closed', 'cancelled')),
    search_round   int NOT NULL DEFAULT 0,                     -- alert rounds sent so far (each one wider)
    last_wave_at   timestamptz,                                -- when the last round went out
    escalated_at   timestamptz,                                -- staff didn't decide in time: BloodRide team alerted
    community_id       int REFERENCES community,             -- the circle the family claims
    community_verified boolean NOT NULL DEFAULT false,       -- proven with a family invite code; round 0 needs it
    circle_wave_at     timestamptz,                          -- when the circle round (round 0) went out
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE donor_alert (
    request_id   int NOT NULL REFERENCES blood_request ON DELETE CASCADE,
    donor_id     int NOT NULL REFERENCES donor,
    round_no     int NOT NULL CHECK (round_no >= 0),           -- 0 = the family's circle, 1+ = distance rounds
    distance_km  numeric(6, 2) NOT NULL,
    sent_at      timestamptz NOT NULL DEFAULT now(),
    seen_at      timestamptz,
    response     text NOT NULL DEFAULT 'pending'
                 CHECK (response IN ('pending', 'accepted', 'declined', 'backup')),
    responded_at timestamptz,
    PRIMARY KEY (request_id, donor_id)
);

-- Masked contact: short messages between the family and the donor, tied to one request.
-- Nobody ever sees a phone number. The thread closes when the request closes.
CREATE TABLE message (
    message_id   serial PRIMARY KEY,
    request_id   int NOT NULL REFERENCES blood_request ON DELETE CASCADE,
    from_user_id int NOT NULL REFERENCES app_user,
    body         text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 500),
    created_at   timestamptz NOT NULL DEFAULT now(),
    seen_at      timestamptz
);

-- ---------- missions and rides
CREATE TABLE fare_rate (
    rate_id        serial PRIMARY KEY,
    base_bdt       numeric(8, 2) NOT NULL CHECK (base_bdt >= 0),
    per_km_bdt     numeric(8, 2) NOT NULL CHECK (per_km_bdt >= 0),
    per_min_bdt    numeric(8, 2) NOT NULL CHECK (per_min_bdt >= 0),
    min_fare_bdt   int NOT NULL CHECK (min_fare_bdt >= 0),
    effective_from timestamptz NOT NULL UNIQUE
);

CREATE TABLE mission (
    mission_id   serial PRIMARY KEY,
    request_id   int NOT NULL,
    donor_id     int NOT NULL,
    rider_id     int REFERENCES rider,                         -- escort both ways; null if the donor goes alone
    status       text NOT NULL DEFAULT 'reserved'
                 CHECK (status IN ('reserved', 'en_route', 'at_hospital', 'donated', 'resting',
                                   'returning', 'completed', 'failed_screening', 'cancelled')),
    travel_mode  text NOT NULL DEFAULT 'self' CHECK (travel_mode IN ('self', 'escorted')),
    pickup_code  char(4),                                      -- the donor tells the rider: escort begins
    dropoff_code char(4),                                      -- the donor tells the rider: trip is over
    arrival_code char(4),                                      -- the donor shows the blood bank counter
    pickup_at    timestamptz,                                  -- rider confirmed the pickup code
    checklist_at timestamptz,                                  -- spare helmet and charged phone, ticked
    donated_at   timestamptz,                                  -- the bag was taken; the 20-minute rest starts
    rest_minutes int NOT NULL DEFAULT 20 CHECK (rest_minutes BETWEEN 0 AND 120),
    car_booked_at timestamptz,                                 -- no rider took it; the team paid for a car
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (request_id, donor_id),
    FOREIGN KEY (request_id, donor_id) REFERENCES donor_alert,
    CONSTRAINT codes_only_when_escorted CHECK (travel_mode = 'escorted' OR (pickup_code IS NULL AND dropoff_code IS NULL))
);

CREATE TABLE trip (                                            -- weak entity: leg 1 to the hospital, leg 2 home
    mission_id      int NOT NULL REFERENCES mission ON DELETE CASCADE,
    leg_no          smallint NOT NULL CHECK (leg_no IN (1, 2)),
    rate_id         int NOT NULL REFERENCES fare_rate,
    direction       text NOT NULL CHECK (direction IN ('to_hospital', 'return')),
    est_km          numeric(6, 2) NOT NULL CHECK (est_km > 0),
    est_min         int NOT NULL CHECK (est_min > 0),
    quoted_fare_bdt int NOT NULL CHECK (quoted_fare_bdt > 0),
    actual_km       numeric(6, 2),
    final_fare_bdt  int,
    started_at      timestamptz,
    ended_at        timestamptz,
    PRIMARY KEY (mission_id, leg_no),
    CONSTRAINT leg_direction CHECK ((leg_no = 1) = (direction = 'to_hospital'))
);

CREATE TABLE mission_event (                                   -- weak entity, audit trail
    mission_id  int NOT NULL REFERENCES mission ON DELETE CASCADE,
    seq         int NOT NULL,
    from_status text,
    to_status   text NOT NULL,
    changed_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (mission_id, seq)
);

CREATE TABLE donation (
    donation_id serial PRIMARY KEY,
    donor_id    int NOT NULL REFERENCES donor,
    mission_id  int UNIQUE REFERENCES mission,                 -- null = self-reported
    donated_on  date NOT NULL CHECK (donated_on <= current_date),
    source      text NOT NULL CHECK (source IN ('bloodride', 'self_reported')),
    CONSTRAINT source_matches_mission CHECK ((source = 'bloodride') = (mission_id IS NOT NULL))
);

-- The next-day question. One per donation, and only a word: fine or unwell.
-- An "unwell" answer goes to the ops queue, never to a public wall.
CREATE TABLE check_in (
    check_in_id serial PRIMARY KEY,
    donation_id int NOT NULL UNIQUE REFERENCES donation ON DELETE CASCADE,
    feeling     text NOT NULL CHECK (feeling IN ('fine', 'unwell')),
    note        text CHECK (note IS NULL OR char_length(note) <= 300),
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- A donor, or a family, can report the other side. Two different people reporting the same account
-- blocks it: one angry message is not evidence, two independent ones are.
CREATE TABLE report (
    report_id     serial PRIMARY KEY,
    request_id    int NOT NULL REFERENCES blood_request ON DELETE CASCADE,
    from_user_id  int NOT NULL REFERENCES app_user,
    about_user_id int NOT NULL REFERENCES app_user,
    reason        text NOT NULL CHECK (reason IN ('pressure', 'spam', 'offensive', 'other')),
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (request_id, from_user_id, about_user_id),
    CONSTRAINT not_about_yourself CHECK (from_user_id <> about_user_id)
);

-- "Please call me" - one press, and the ops desk has both numbers and a task. The app never carries
-- a number, so a call is the one thing that has to be relayed by a human.
CREATE TABLE relay_call (
    relay_id    serial PRIMARY KEY,
    request_id  int NOT NULL REFERENCES blood_request ON DELETE CASCADE,
    from_user_id int NOT NULL REFERENCES app_user,
    note        text CHECK (note IS NULL OR char_length(note) <= 200),
    created_at  timestamptz NOT NULL DEFAULT now(),
    done_at     timestamptz,
    done_by     int REFERENCES app_user
);

-- The numbers the ops desk rings when a blood bank is late, or a rider is stuck. Kept in the
-- database rather than in someone's head.
CREATE TABLE ops_contact (
    contact_id serial PRIMARY KEY,
    role       text NOT NULL,
    name       text NOT NULL,
    phone      text NOT NULL,
    sort       int NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payment (
    payment_id   serial PRIMARY KEY,
    request_id   int NOT NULL REFERENCES blood_request,
    payer        text NOT NULL DEFAULT 'patient' CHECK (payer IN ('patient')),
    amount_bdt   int NOT NULL CHECK (amount_bdt > 0),
    method       text NOT NULL DEFAULT 'bkash' CHECK (method IN ('bkash')),
    bkash_txn_id text UNIQUE,
    status       text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded', 'confirmed', 'refunded')),
    paid_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payout_entry (                                    -- append-only (trg_payout_immutable, Sprint 4)
    entry_id   serial PRIMARY KEY,
    mission_id int NOT NULL,
    leg_no     smallint NOT NULL,
    kind       text NOT NULL CHECK (kind IN ('fare', 'adjustment')),
    amount_bdt int NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (mission_id, leg_no) REFERENCES trip
);

-- ---------- indexes
CREATE INDEX donor_home_gix          ON donor USING gist (home_location);
CREATE INDEX hospital_loc_gix        ON hospital USING gist (location);
CREATE INDEX donor_alert_donor_idx   ON donor_alert (donor_id, response);
CREATE INDEX blood_request_state_idx ON blood_request (status, created_at);
CREATE INDEX donation_donor_idx      ON donation (donor_id, donated_on);
CREATE INDEX community_member_user_idx ON community_member (user_id);
CREATE INDEX message_request_idx     ON message (request_id, created_at);
CREATE INDEX referral_inviter_idx    ON referral (inviter_id);

-- One active trip per rider, enforced by the database rather than by a check in the app.
-- (A rider cannot be in two places, and accept_mission's BR024 is only a friendlier message.)
CREATE UNIQUE INDEX rider_active_trip_uidx ON mission (rider_id)
 WHERE rider_id IS NOT NULL AND status NOT IN ('completed', 'cancelled', 'failed_screening');

-- And one active mission per donor. A donor cannot be on the way to two hospitals, whatever the
-- pages allow. Found because the demo data showed the same donor on two missions at once.
CREATE UNIQUE INDEX donor_active_mission_uidx ON mission (donor_id)
 WHERE status NOT IN ('completed', 'cancelled', 'failed_screening');
