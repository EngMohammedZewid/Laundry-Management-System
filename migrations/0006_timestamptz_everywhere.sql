DO $$
DECLARE
  tz constant text := 'Africa/Cairo';
  tol constant interval := interval '2 minutes';
  r record;
  orders_created_ref text;
  ref_sql text;
  shifted text;
  cond text;
  alter_list text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('timestamptz_migration_0006'));

  -- Step 1: shift values that JavaScript wrote as UTC (first run only).
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'activity_logs'
      AND column_name = 'created_at' AND data_type = 'timestamp without time zone'
  ) THEN
    CREATE TABLE IF NOT EXISTS timestamp_tz_migration_audit (
      id serial PRIMARY KEY,
      table_name text NOT NULL,
      column_name text NOT NULL,
      row_id integer NOT NULL,
      old_value timestamp NOT NULL,
      new_value timestamp NOT NULL,
      migrated_at timestamptz NOT NULL DEFAULT now()
    );

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'orders'
        AND column_name = 'created_at' AND data_type = 'timestamp without time zone'
    ) THEN
      orders_created_ref := 'SELECT t.created_at';
    ELSE
      orders_created_ref := format('SELECT (t.created_at AT TIME ZONE %L)', tz);
    END IF;

    -- tbl, col, refs (Cairo-clock timestamps for row t), keep (rows never shifted)
    FOR r IN
      SELECT * FROM (VALUES
        ('users', 'updated_at',
          'SELECT t.created_at UNION ALL SELECT l.created_at FROM activity_logs l WHERE l.entity_type = ''user'' AND l.entity_id = t.id', 'false'),
        ('customers', 'updated_at',
          'SELECT t.created_at UNION ALL SELECT l.created_at FROM activity_logs l WHERE l.entity_type = ''customer'' AND l.entity_id = t.id', 'false'),
        ('services', 'updated_at',
          'SELECT t.created_at UNION ALL SELECT l.created_at FROM activity_logs l WHERE l.entity_type = ''service'' AND l.entity_id = t.id', 'false'),
        ('items', 'updated_at',
          'SELECT t.created_at UNION ALL SELECT l.created_at FROM activity_logs l WHERE l.entity_type = ''item'' AND l.entity_id = t.id', 'false'),
        ('service_pricing', 'updated_at',
          'SELECT t.created_at UNION ALL SELECT l.created_at FROM activity_logs l WHERE l.entity_type = ''pricing'' AND l.entity_id = t.id', 'false'),
        ('workers', 'updated_at',
          'SELECT t.created_at UNION ALL SELECT l.created_at FROM activity_logs l WHERE l.entity_type = ''worker'' AND l.entity_id = t.id', 'false'),
        ('orders', 'updated_at',
          '__ORDERS_CREATED__ UNION ALL SELECT l.created_at FROM activity_logs l WHERE l.entity_type = ''order'' AND l.entity_id = t.id', 'false'),
        ('orders', 'completed_at',
          'SELECT l.created_at FROM activity_logs l WHERE l.entity_type = ''order'' AND l.entity_id = t.id', 'false'),
        ('orders', 'delivered_at',
          'SELECT l.created_at FROM activity_logs l WHERE l.entity_type = ''order'' AND l.entity_id = t.id', 'false'),
        ('order_workers', 'completed_at',
          'SELECT l.created_at FROM activity_logs l WHERE l.entity_type = ''order_worker'' AND l.entity_id = t.id', 'false'),
        ('pos_sessions', 'closed_at',
          'SELECT l.created_at FROM activity_logs l WHERE l.entity_type = ''pos_session'' AND l.entity_id = t.id UNION ALL SELECT p.created_at FROM pos_transactions p WHERE p.session_id = t.id', 'false'),
        ('invoices', 'updated_at',
          'SELECT t.created_at UNION ALL SELECT p.created_at FROM invoice_payments p WHERE p.invoice_id = t.id UNION ALL SELECT i.created_at FROM invoice_items i WHERE i.invoice_id = t.id', 'false'),
        ('worker_attendance', 'check_in', 'SELECT t.created_at', 'false'),
        ('worker_attendance', 'check_out', 'SELECT t.created_at', 'false'),
        -- A date picked in the form arrives as midnight and already names the Cairo day.
        ('worker_transactions', 'transaction_date', 'SELECT t.created_at', 't.transaction_date::time = time ''00:00:00''')
      ) AS v(tbl, col, refs, keep)
    LOOP
      CONTINUE WHEN NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = r.tbl
          AND column_name = r.col AND data_type = 'timestamp without time zone'
      );

      ref_sql := replace(r.refs, '__ORDERS_CREATED__', orders_created_ref);
      shifted := format('((t.%I AT TIME ZONE ''UTC'') AT TIME ZONE %L)', r.col, tz);
      cond := format(
        't.%1$I IS NOT NULL AND NOT (%2$s) AND NOT ('
        || 'EXISTS (SELECT 1 FROM (%3$s) ref(ts) WHERE ref.ts BETWEEN t.%1$I - %4$L::interval AND t.%1$I + %4$L::interval)'
        || ' AND NOT EXISTS (SELECT 1 FROM (%3$s) ref(ts) WHERE ref.ts BETWEEN %5$s - %4$L::interval AND %5$s + %4$L::interval))',
        r.col, r.keep, ref_sql, tol, shifted
      );

      EXECUTE format(
        'INSERT INTO timestamp_tz_migration_audit (table_name, column_name, row_id, old_value, new_value) '
        || 'SELECT %L, %L, t.id, t.%I, %s FROM %I t WHERE %s',
        r.tbl, r.col, r.col, shifted, r.tbl, cond
      );
      EXECUTE format('UPDATE %I t SET %I = %s WHERE %s', r.tbl, r.col, shifted, cond);
    END LOOP;
  END IF;

  -- Step 2: every remaining naive column now holds Cairo wall-clock time.
  FOR r IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables tb
      ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
    WHERE c.table_schema = 'public'
      AND tb.table_type = 'BASE TABLE'
      AND c.data_type = 'timestamp without time zone'
      AND c.table_name <> 'timestamp_tz_migration_audit'
    GROUP BY c.table_name
  LOOP
    SELECT string_agg(
      format('ALTER COLUMN %1$I TYPE timestamptz USING %1$I AT TIME ZONE %2$L', c.column_name, tz),
      ', ' ORDER BY c.ordinal_position
    )
    INTO alter_list
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = r.table_name
      AND c.data_type = 'timestamp without time zone';

    EXECUTE format('ALTER TABLE %I %s', r.table_name, alter_list);
  END LOOP;
END
$$;
