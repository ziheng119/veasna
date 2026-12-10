-- Migration: family members go with their family to stations they are not seen at. Idempotent.
-- Run: psql -U <user> -d <database> -f migrations/038_with_family.sql
--
-- A family moves between stations together (utils/familyMoves.js). When the family goes to a
-- station only some members need (e.g. Dental for one of them), the others go along without it
-- being added to their own route: visits.with_family_at names that station, and with_family_since
-- is when they arrived there. While it is set it is the visit's current station; their own
-- next station (visit_stations) waits until the family moves on. NULL otherwise, so existing rows
-- and records merged from other hosts stay valid. visit_stations rows stay a record of stations
-- the patient was actually seen at.
ALTER TABLE visits ADD COLUMN IF NOT EXISTS with_family_at VARCHAR(30);
ALTER TABLE visits ADD COLUMN IF NOT EXISTS with_family_since TIMESTAMP;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'visits_with_family_at_check') THEN
    ALTER TABLE visits ADD CONSTRAINT visits_with_family_at_check
      CHECK (with_family_at IS NULL OR with_family_at IN ('triage', 'consultation', 'physiotherapy', 'dental', 'seva', 'pharmacy'));
  END IF;
END $$;
