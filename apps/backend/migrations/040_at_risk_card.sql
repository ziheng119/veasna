-- Migration: the at-risk card question at registration. Idempotent.
-- Run: psql -U <user> -d <database> -f migrations/040_at_risk_card.sql
--
-- "Does patient have at-risk card?" replaces "Does patient know about HEF?" on the registration
-- form. Kept on the visit's hef row:
--   has_at_risk_card  NULL means not asked: visits registered before this, or by an older app.
--   know_of_hef       No longer asked, so it may be NULL. Earlier answers are kept as they were.
ALTER TABLE hef ADD COLUMN IF NOT EXISTS has_at_risk_card BOOLEAN;
ALTER TABLE hef ALTER COLUMN know_of_hef DROP NOT NULL;
