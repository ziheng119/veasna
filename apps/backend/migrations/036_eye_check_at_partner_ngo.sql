-- Migration: eye readings move from Triage to Partner NGO. Idempotent.
-- Run: psql -U <user> -d <database> -f migrations/036_eye_check_at_partner_ngo.sql
--
-- Triage no longer takes the Snellen test: it asks the patient about their eyes and ticks
-- "Suspected eye problems", which sends them to Partner NGO, where the eyes are checked.
--
-- visual_acuity.suspected_eye_problems: ticked at Triage. Readings and refer_optician already saved
-- on visual_acuity (from Triage, before this change) are kept and still shown.
-- seva.refer_optician: "Send to optician" (under "Suspected myopia"), now ticked at Partner NGO.
-- Listed on the Analytics page with visual_acuity.refer_optician from earlier visits.
-- Both default to FALSE, so existing rows and records merged from other hosts stay valid.
ALTER TABLE visual_acuity ADD COLUMN IF NOT EXISTS suspected_eye_problems BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE seva ADD COLUMN IF NOT EXISTS refer_optician BOOLEAN NOT NULL DEFAULT FALSE;
