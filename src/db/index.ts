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
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS predicted_delivery_date date;`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method varchar(50) DEFAULT 'cash';`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_sub_type varchar(50);`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status varchar(50) DEFAULT 'unpaid';`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS down_payment_amount numeric(10,2) DEFAULT 0.00;`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS remaining_balance numeric(10,2) DEFAULT 0.00;`);
    await pool.query(`ALTER TABLE order_workers ADD COLUMN IF NOT EXISTS stage varchar(100) DEFAULT 'general';`);
    await pool.query(`ALTER TABLE order_workers ADD COLUMN IF NOT EXISTS status varchar(50) DEFAULT 'assigned';`);
    await pool.query(`ALTER TABLE order_workers ADD COLUMN IF NOT EXISTS completed_at timestamp;`);
  } catch (error) {
    console.error('Failed to ensure order columns:', error);
  }
}

void ensureOrderColumns();
