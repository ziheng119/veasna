-- Migration: "See past patients" on by default, and "See past visits" apart from it. Idempotent.
-- Run: psql -U <user> -d <database> -f migrations/035_view_past_visits.sql
--
-- view_past now covers patients from earlier days (the whole Patient List, so a returning patient's
-- details fill in at registration) and is a default permission. view_past_visits covers the records of
-- earlier visits and is off by default (utils/permissions.js). Accounts that had view_past could see
-- every earlier visit, so they keep that with view_past_visits. Other accounts keep their permissions.
-- Runs once: the column default records that it has been applied, so a later untick is kept.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'permissions'
          AND column_default LIKE '%view_past%'
    ) THEN
        UPDATE users
        SET permissions = array_append(permissions, 'view_past_visits'), last_updated_at = NOW()
        WHERE 'view_past' = ANY(permissions) AND NOT ('view_past_visits' = ANY(permissions));
        ALTER TABLE users ALTER COLUMN permissions SET DEFAULT ARRAY['view_today', 'edit_today', 'view_past']::TEXT[];
    END IF;
END $$;
