-- Migration: an optional second blood pressure reading. Idempotent; runs at every start-up.
-- Run: psql -U <user> -d <database> -f migrations/042_second_bp_reading.sql
--
-- Doctors measure a high blood pressure again to confirm it. Registration offers the second
-- reading only when the first is high (>= 140 systolic or >= 90 diastolic). Both columns are
-- filled together or both left NULL; NULL for visits with one reading, and for visits before this.
ALTER TABLE vitals ADD COLUMN IF NOT EXISTS bp_systolic_2 INT;
ALTER TABLE vitals ADD COLUMN IF NOT EXISTS bp_diastolic_2 INT;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vitals_second_bp_pair_check' AND conrelid = 'vitals'::regclass) THEN
    ALTER TABLE vitals ADD CONSTRAINT vitals_second_bp_pair_check
      CHECK ((bp_systolic_2 IS NULL) = (bp_diastolic_2 IS NULL));
  END IF;
END $$;
