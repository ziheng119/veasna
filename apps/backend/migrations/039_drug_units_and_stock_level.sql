-- Migration: what each drug's stock is counted in, and its total stock level. Idempotent.
-- Run: psql -U <user> -d <database> -f migrations/039_drug_units_and_stock_level.sql
--
-- pharmacy.unit: pills, bottles, tubes, inhalers or sachets (shared/drugUnits.json). Stock,
-- prescriptions and dispenses stay whole numbers of that unit. NULL for drugs added before units:
-- they work as before until someone sets one.
-- pharmacy.total_stock_level: the 100% mark for the stock badge (Low up to 25% of it, Medium up to
-- 50%). Filled by the drug's first stock count above 0 (routes/pharmacy.js) and editable by hand.
-- NULL until then; the badge then uses the old rule (20 or fewer is low).
-- prescriptions.unit / pharmacy_dispenses.unit: the drug's unit when it was prescribed or
-- dispensed, so changing a drug's unit later doesn't relabel them. NULL for older rows.
ALTER TABLE pharmacy ADD COLUMN IF NOT EXISTS unit VARCHAR(20);
ALTER TABLE pharmacy ADD COLUMN IF NOT EXISTS total_stock_level INT;
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS unit VARCHAR(20);
ALTER TABLE pharmacy_dispenses ADD COLUMN IF NOT EXISTS unit VARCHAR(20);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pharmacy_unit_check') THEN
    ALTER TABLE pharmacy ADD CONSTRAINT pharmacy_unit_check
      CHECK (unit IS NULL OR unit IN ('pills', 'bottles', 'tubes', 'inhalers', 'sachets'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pharmacy_total_stock_level_check') THEN
    ALTER TABLE pharmacy ADD CONSTRAINT pharmacy_total_stock_level_check
      CHECK (total_stock_level IS NULL OR total_stock_level > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'prescriptions_unit_check') THEN
    ALTER TABLE prescriptions ADD CONSTRAINT prescriptions_unit_check
      CHECK (unit IS NULL OR unit IN ('pills', 'bottles', 'tubes', 'inhalers', 'sachets'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pharmacy_dispenses_unit_check') THEN
    ALTER TABLE pharmacy_dispenses ADD CONSTRAINT pharmacy_dispenses_unit_check
      CHECK (unit IS NULL OR unit IN ('pills', 'bottles', 'tubes', 'inhalers', 'sachets'));
  END IF;
END $$;
