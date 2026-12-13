-- Migration: who wrote the consultation notes. Idempotent; runs at every start-up.
-- Run: psql -U <user> -d <database> -f migrations/041_consultation_doctor_names.sql
--
-- A screening day's account is shared by every doctor, so last_updated_by can't tell them apart.
-- Each Consult laptop asks its doctor to pick their name from the referral doctors list (kept on
-- that laptop for the day) and sends it with the notes. Every doctor who saved the notes is kept,
-- in the order they first saved: {"Dr Lim Huai Yang", "Dr Nadia Wong"}. Empty for notes saved
-- before this, or by an admin on Patient Details.
--
-- The first version (13 Dec 2026) kept initials in doctor_initials; it is renamed, keeping any
-- initials already saved.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'consultation' AND column_name = 'doctor_initials')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'consultation' AND column_name = 'doctor_names') THEN
    ALTER TABLE consultation RENAME COLUMN doctor_initials TO doctor_names;
  END IF;
END $$;
ALTER TABLE consultation ADD COLUMN IF NOT EXISTS doctor_names TEXT[] NOT NULL DEFAULT '{}';
