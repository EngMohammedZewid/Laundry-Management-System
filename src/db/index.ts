import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    connectionString: databaseUrl,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

export const db = drizzle(pool);

export async function ensureOrderColumns() {
  try {
    await pool.query(`ALTER TYPE order_status ADD VALUE IF NOT EXISTS 'delivered';`);
    await pool.query(`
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
    `);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS predicted_delivery_date date;`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method varchar(50) DEFAULT 'cash';`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_sub_type varchar(50);`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status varchar(50) DEFAULT 'unpaid';`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS down_payment_amount numeric(10,2) DEFAULT 0.00;`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS remaining_balance numeric(10,2) DEFAULT 0.00;`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_by_id integer REFERENCES users(id);`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS received_by_name varchar(150);`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_notes text;`);
    await pool.query(`ALTER TABLE order_workers ADD COLUMN IF NOT EXISTS stage varchar(100) DEFAULT 'general';`);
    await pool.query(`ALTER TABLE order_workers ADD COLUMN IF NOT EXISTS status varchar(50) DEFAULT 'assigned';`);
    await pool.query(`ALTER TABLE order_workers ADD COLUMN IF NOT EXISTS completed_at timestamp;`);
  } catch (error) {
    console.error('Failed to ensure order columns:', error);
  }
}

export async function ensureFinancialTables() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS operating_expenses (
        id serial PRIMARY KEY,
        amount numeric(10,2) NOT NULL,
        payment_method varchar(50) NOT NULL,
        description text NOT NULL,
        expense_date timestamp NOT NULL DEFAULT now(),
        pos_transaction_id integer REFERENCES pos_transactions(id),
        created_by_id integer NOT NULL REFERENCES users(id),
        created_at timestamp NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS operating_expenses_expense_date_idx ON operating_expenses (expense_date);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS operating_expenses_payment_method_idx ON operating_expenses (payment_method);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS operating_expenses_pos_transaction_idx ON operating_expenses (pos_transaction_id);`);
  } catch (error) {
    console.error('Failed to ensure financial tables:', error);
  }
}

// ALTER TABLE takes a table lock even when the column exists, so run it once per server
// process and let every POS route await the same promise.
let posColumnsReady: Promise<void> | null = null;

export function ensurePosColumns(): Promise<void> {
  posColumnsReady ??= (async () => {
    try {
      await pool.query(`ALTER TABLE pos_sessions ADD COLUMN IF NOT EXISTS cash_count jsonb;`);
      await pool.query(`ALTER TABLE pos_sessions ADD COLUMN IF NOT EXISTS variance_reason text;`);
    } catch (error) {
      console.error('Failed to ensure POS columns:', error);
      posColumnsReady = null;
    }
  })();
  return posColumnsReady;
}

void ensureOrderColumns();
void ensureFinancialTables();
void ensurePosColumns();
