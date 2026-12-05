-- The first migration: a list of what has been applied. Every later file records itself here, so
-- "which database is this?" is a question with an answer.
CREATE TABLE IF NOT EXISTS schema_version (
    version    text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO schema_version (version) VALUES ('0001_schema_version') ON CONFLICT DO NOTHING;
