-- Record who physically received an order at handover and any note taken at that moment.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS received_by_name varchar(150);

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS delivery_notes text;
