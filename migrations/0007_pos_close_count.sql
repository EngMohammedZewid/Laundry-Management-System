-- Store the notes/coins counted when a POS session is closed, and the reason for any
-- difference between the counted and the expected cash.

ALTER TABLE pos_sessions
  ADD COLUMN IF NOT EXISTS cash_count jsonb;

ALTER TABLE pos_sessions
  ADD COLUMN IF NOT EXISTS variance_reason text;
