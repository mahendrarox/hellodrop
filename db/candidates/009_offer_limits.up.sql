-- Disposable hd_inventory test schema only, separate from Studio's 017.
-- Apply in a transaction. Existing out-of-range rows block the alteration.
ALTER TABLE hd_inventory.drop_runs
  DROP CONSTRAINT drop_runs_price_cents_check,
  DROP CONSTRAINT drop_runs_quantity_check,
  ADD CONSTRAINT drop_runs_price_cents_check CHECK (price_cents BETWEEN 500 AND 75000 AND price_cents % 100=0),
  ADD CONSTRAINT drop_runs_quantity_check CHECK (quantity BETWEEN 5 AND 300);
ALTER TABLE hd_inventory.claims
  DROP CONSTRAINT claims_unit_cents_check,
  ADD CONSTRAINT claims_unit_cents_check CHECK (unit_cents BETWEEN 500 AND 75000 AND unit_cents % 100=0);
