-- Migration: a date of birth worked out from an age. Idempotent; runs at every start-up.
-- Run: psql -U <user> -d <database> -f migrations/043_estimated_date_of_birth.sql
--
-- Many patients don't know their date of birth. Registration and Patient Details take an age
-- instead and save 1 January of (this year - age), marked here as estimated, so ages and the
-- analytics age groups still work. Screens show "Age 45, DOB unknown" for it, never the 1 Jan
-- date, and the Face ID leaves it out (set_patient_face_id, migration 007).
ALTER TABLE patients ADD COLUMN IF NOT EXISTS date_of_birth_estimated BOOLEAN NOT NULL DEFAULT FALSE;
