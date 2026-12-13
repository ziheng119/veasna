-- Migration: who wrote the consultation notes. Idempotent.
-- Run: psql -U <user> -d <database> -f migrations/041_consultation_doctor_initials.sql
--
-- A screening day's account is shared by every doctor, so last_updated_by can't tell them apart.
-- Each Consult laptop asks its doctor for their initials (kept on that laptop for the day) and
-- sends them with the notes. Every doctor who saved the notes is kept, in the order they first
-- saved: {LHY, AB}. Empty for notes saved before this, or by an admin on Patient Details.
ALTER TABLE consultation ADD COLUMN IF NOT EXISTS doctor_initials TEXT[] NOT NULL DEFAULT '{}';
