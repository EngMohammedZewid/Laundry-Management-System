DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'orders'
      AND column_name = 'created_at'
      AND data_type = 'timestamp without time zone'
  ) THEN
    ALTER TABLE orders
      ALTER COLUMN created_at TYPE timestamptz
      USING created_at AT TIME ZONE 'Africa/Cairo';
  END IF;
END
$$;
