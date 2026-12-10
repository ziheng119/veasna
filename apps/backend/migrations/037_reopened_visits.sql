-- Migration: a finished visit can be brought back into today's screening. Idempotent.
-- Run: psql -U <user> -d <database> -f migrations/037_reopened_visits.sql
--
-- visits.reopened_at / reopened_by: the last time someone brought the visit back after it was
-- finished or discharged (POST /api/queue/{visitId}/reopen), and who. Reopening clears
-- completed_at, so these keep the record that the visit was finished once; the route before and
-- after is in visit_station_route_history. NULL for visits never reopened, so existing rows and
-- records merged from other hosts stay valid.
ALTER TABLE visits ADD COLUMN IF NOT EXISTS reopened_at TIMESTAMP;
ALTER TABLE visits ADD COLUMN IF NOT EXISTS reopened_by INT REFERENCES users(id) ON UPDATE CASCADE;
