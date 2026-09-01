-- POS production hardening: idempotency, refund linkage, and single active session safety.

ALTER TABLE pos_transactions
  ADD COLUMN IF NOT EXISTS reference varchar(255),
  ADD COLUMN IF NOT EXISTS idempotency_key varchar(100);

ALTER TABLE invoice_payments
  ADD COLUMN IF NOT EXISTS is_refund boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS refunded_payment_id integer,
  ADD COLUMN IF NOT EXISTS idempotency_key varchar(100);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invoice_payments_refunded_payment_id_fkey'
  ) THEN
    ALTER TABLE invoice_payments
      ADD CONSTRAINT invoice_payments_refunded_payment_id_fkey
      FOREIGN KEY (refunded_payment_id)
      REFERENCES invoice_payments(id);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS pos_sessions_single_open_idx
  ON pos_sessions (is_open)
  WHERE is_open = true;

CREATE UNIQUE INDEX IF NOT EXISTS pos_transactions_idempotency_key_idx
  ON pos_transactions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS invoice_payments_idempotency_key_idx
  ON invoice_payments (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS pos_sessions_opened_at_idx
  ON pos_sessions (opened_at);

CREATE INDEX IF NOT EXISTS pos_transactions_session_created_at_idx
  ON pos_transactions (session_id, created_at);

CREATE INDEX IF NOT EXISTS pos_transactions_invoice_idx
  ON pos_transactions (invoice_id);

CREATE INDEX IF NOT EXISTS pos_transactions_order_idx
  ON pos_transactions (order_id);

CREATE INDEX IF NOT EXISTS invoice_payments_refunded_payment_idx
  ON invoice_payments (refunded_payment_id);

CREATE INDEX IF NOT EXISTS invoice_payments_invoice_created_at_idx
  ON invoice_payments (invoice_id, created_at);
