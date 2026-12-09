-- Migration: Cambodian National Identity Card (NID) number on the patient. Idempotent.
-- Run: psql -U <user> -d <database> -f migrations/034_patient_nid.sql
--
-- patients.nid: optional, asked at registration under Address. Free text
-- (no format enforced) and not unique, so records from different hosts still merge cleanly.
-- NULL means not given or registered by an older app.
ALTER TABLE patients ADD COLUMN IF NOT EXISTS nid VARCHAR(50);
