-- Add delivered order status and delivery actor tracking for final customer handover.

ALTER TYPE order_status ADD VALUE IF NOT EXISTS 'delivered';

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS delivered_by_id integer REFERENCES users(id);
