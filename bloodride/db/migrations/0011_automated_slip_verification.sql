-- Automated slip verification beyond exact SHA-256 duplicate:
--   1. Near-duplicate perceptual image hash (64-bit dHash, Hamming distance <= 8)
--   2. BMDC known-doctors registry lookup
--   3. Hospital + doctor + issued_on + blood_group dedup conflict check
-- Hospital staff remain the final approval gate (trg_require_approved_slip).
CREATE TABLE IF NOT EXISTS known_doctor (
    bmdc_reg_no text PRIMARY KEY,
    full_name   text NOT NULL,
    hospital_id int REFERENCES hospital,
    department  text,
    verified    boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE requisition_slip
  ADD COLUMN IF NOT EXISTS image_dhash       text,
  ADD COLUMN IF NOT EXISTS near_duplicate_of int REFERENCES requisition_slip(slip_id),
  ADD COLUMN IF NOT EXISTS doctor_verified   boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dedup_conflict_of int REFERENCES requisition_slip(slip_id);

CREATE INDEX IF NOT EXISTS slip_dhash_idx ON requisition_slip (image_dhash) WHERE image_dhash IS NOT NULL;
CREATE INDEX IF NOT EXISTS slip_doctor_date_idx ON requisition_slip (doctor_reg_no, issued_on)
    WHERE doctor_reg_no IS NOT NULL AND issued_on IS NOT NULL;

CREATE OR REPLACE FUNCTION hex_hamming_distance(a text, b text) RETURNS int
LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT CASE
        WHEN length(a) = 16 AND length(b) = 16
         AND a ~ '^[0-9a-fA-F]{16}$' AND b ~ '^[0-9a-fA-F]{16}$'
        THEN bit_count((('x' || a)::bit(64) # ('x' || b)::bit(64)))::int
        ELSE 64
    END
$$;

CREATE OR REPLACE FUNCTION verify_slip_automated(
    p_slip_id int,
    p_ocr_text text,
    p_dhash text DEFAULT NULL)
RETURNS TABLE(
    check_status text,
    failed_checks text[],
    near_duplicate_of int,
    doctor_verified boolean,
    dedup_conflict_of int)
LANGUAGE plpgsql AS $$
DECLARE
    v_base_status text;
    v_failed      text[];
    v_near_dup    int;
    v_doc_ok      boolean := false;
    v_dedup       int;
    v_reg         text;
    v_issued      date;
    v_hospital_id int;
    v_group       text;
BEGIN
    SELECT c.check_status, c.failed_checks
      INTO v_base_status, v_failed
      FROM auto_check_slip(p_slip_id, coalesce(p_ocr_text, '')) c;

    IF p_dhash IS NOT NULL AND length(p_dhash) = 16 THEN
        UPDATE requisition_slip SET image_dhash = lower(p_dhash) WHERE slip_id = p_slip_id;
        SELECT s.slip_id INTO v_near_dup
          FROM requisition_slip s
         WHERE s.slip_id <> p_slip_id
           AND s.image_dhash IS NOT NULL
           AND hex_hamming_distance(s.image_dhash, lower(p_dhash)) <= 8
         ORDER BY s.slip_id ASC
         LIMIT 1;
        IF v_near_dup IS NOT NULL THEN
            v_failed := array_append(v_failed, 'near_duplicate_image');
        END IF;
    END IF;

    SELECT s.doctor_reg_no, s.issued_on, r.hospital_id, r.blood_group
      INTO v_reg, v_issued, v_hospital_id, v_group
      FROM requisition_slip s
      JOIN blood_request r USING (slip_id)
     WHERE s.slip_id = p_slip_id;

    IF v_reg IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM known_doctor kd
             WHERE upper(kd.bmdc_reg_no) = upper(v_reg) AND kd.verified
        ) INTO v_doc_ok;
        IF NOT v_doc_ok THEN
            v_failed := array_append(v_failed, 'unknown_bmdc_doctor');
        END IF;
    END IF;

    IF v_reg IS NOT NULL AND v_issued IS NOT NULL THEN
        SELECT s2.slip_id INTO v_dedup
          FROM requisition_slip s2
          JOIN blood_request r2 USING (slip_id)
         WHERE s2.slip_id <> p_slip_id
           AND s2.check_status <> 'rejected'
           AND upper(s2.doctor_reg_no) = upper(v_reg)
           AND s2.issued_on = v_issued
           AND r2.hospital_id = v_hospital_id
           AND r2.blood_group = v_group
         ORDER BY s2.slip_id ASC
         LIMIT 1;
        IF v_dedup IS NOT NULL THEN
            v_failed := array_append(v_failed, 'duplicate_doctor_date_slip');
        END IF;
    END IF;

    IF v_near_dup IS NOT NULL OR v_dedup IS NOT NULL OR (v_reg IS NOT NULL AND NOT v_doc_ok) THEN
        v_base_status := 'needs_review';
    END IF;

    UPDATE requisition_slip s
       SET check_status      = CASE WHEN s.check_status IN ('verified', 'rejected') THEN s.check_status ELSE v_base_status END,
           near_duplicate_of = v_near_dup,
           doctor_verified   = v_doc_ok,
           dedup_conflict_of = v_dedup
     WHERE s.slip_id = p_slip_id;

    RETURN QUERY
    SELECT s.check_status, v_failed, s.near_duplicate_of, s.doctor_verified, s.dedup_conflict_of
      FROM requisition_slip s WHERE s.slip_id = p_slip_id;
END $$;

-- Seed verified BMDC doctors across the three pilot hospitals (including A-12345 used in tests).
INSERT INTO known_doctor (bmdc_reg_no, full_name, hospital_id, department)
SELECT v.reg, v.doc_name, h.hospital_id, v.dept
  FROM (VALUES
    ('A-12345', 'Dr. Mahbubur Rahman', 'Dhaka Medical College Hospital', 'Transfusion Medicine'),
    ('A-44219', 'Dr. Nusrat Jahan',    'Dhaka Medical College Hospital', 'Haematology'),
    ('A-51802', 'Dr. Tanvir Ahmed',    'Bangladesh Medical University Hospital', 'Transfusion Medicine'),
    ('A-60314', 'Dr. Farhana Yasmin',  'Square Hospital', 'Blood Bank')
  ) AS v(reg, doc_name, hosp_name, dept)
  LEFT JOIN hospital h ON h.name = v.hosp_name
ON CONFLICT (bmdc_reg_no) DO NOTHING;

INSERT INTO schema_version (version) VALUES ('0011_automated_slip_verification') ON CONFLICT DO NOTHING;
