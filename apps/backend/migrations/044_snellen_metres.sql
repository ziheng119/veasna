-- Migration: Snellen readings in metres. Idempotent; runs at every start-up.
-- Run: psql -U <user> -d <database> -f migrations/044_snellen_metres.sql
--
-- The clinic uses a 6-metre chart, so the built-in list (shared/formOptions.json) is now
-- 6/3 ... 6/60, and new readings must be in metres. A Snellen list an admin saved on the Station
-- data page in feet (20/20 ...) is removed once, so the host offers the metres list; a list saved
-- after this can only hold metres, so it is never removed.
--
-- Only the list of choices changes. Readings already recorded on visits (visual_acuity, seva) are
-- not touched: they stay exactly as recorded, feet included.
DO $$
BEGIN
  IF to_regclass('form_options') IS NOT NULL THEN
    DELETE FROM form_options
    WHERE list_key = 'snellen'
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(items) AS item WHERE item->>'id' !~ '^6/');
  END IF;
END $$;
