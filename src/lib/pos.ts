import { sql } from 'drizzle-orm';
import { AuthUser } from '@/lib/auth';
import { normalizeMoneyInput } from '@/lib/money';

export type PosRole = AuthUser['role'];

export interface PosSessionRow {
  id: number;
  session_number: string;
  user_id: number;
  opening_balance: string;
  closing_balance: string | null;
  expected_balance: string | null;
  variance: string | null;
  is_open: boolean;
  opened_at: Date;
  closed_at: Date | null;
  notes: string | null;
}

export interface PosTransactionSummary {
  sales: string;
  cashIn: string;
  cashOut: string;
  refunds: string;
  expected: string;
}

export interface LedgerEvent {
  transactionType: 'sale' | 'cash_in' | 'cash_out' | 'opening' | 'closing' | 'refund';
  amount: string;
}

const POS_ALLOWED_ROLES: PosRole[] = ['admin', 'manager', 'cashier'];
const POS_REFUND_ALLOWED_ROLES: PosRole[] = ['admin', 'manager'];

export function canUsePos(user: AuthUser | null): boolean {
  return !!user && POS_ALLOWED_ROLES.includes(user.role);
}

export function canRefundFromPos(user: AuthUser | null): boolean {
  return !!user && POS_REFUND_ALLOWED_ROLES.includes(user.role);
}

export async function lockActiveSession(tx: any): Promise<PosSessionRow | null> {
  const result = await tx.execute(sql`
    SELECT *
    FROM pos_sessions
    WHERE is_open = true
    ORDER BY opened_at DESC
    LIMIT 1
    FOR UPDATE
  `);

  const rows = result.rows as PosSessionRow[];
  return rows[0] ?? null;
}

export async function lockSessionById(tx: any, sessionId: number): Promise<PosSessionRow | null> {
  const result = await tx.execute(sql`
    SELECT *
    FROM pos_sessions
    WHERE id = ${sessionId}
    LIMIT 1
    FOR UPDATE
  `);

  const rows = result.rows as PosSessionRow[];
  return rows[0] ?? null;
}

export async function computeExpectedBalance(tx: any, sessionId: number, openingBalance: string): Promise<PosTransactionSummary> {
  const result = await tx.execute(sql`
    SELECT
      COALESCE(SUM(CASE WHEN transaction_type = 'sale' THEN amount ELSE 0 END), 0)::numeric(10,2) AS sales,
      COALESCE(SUM(CASE WHEN transaction_type = 'cash_in' THEN amount ELSE 0 END), 0)::numeric(10,2) AS cash_in,
      COALESCE(SUM(CASE WHEN transaction_type = 'cash_out' THEN amount ELSE 0 END), 0)::numeric(10,2) AS cash_out,
      COALESCE(SUM(CASE WHEN transaction_type = 'refund' THEN amount ELSE 0 END), 0)::numeric(10,2) AS refunds,
      (
        ${openingBalance}::numeric(10,2)
        + COALESCE(SUM(CASE WHEN transaction_type = 'sale' THEN amount ELSE 0 END), 0)
        + COALESCE(SUM(CASE WHEN transaction_type = 'cash_in' THEN amount ELSE 0 END), 0)
        - COALESCE(SUM(CASE WHEN transaction_type = 'cash_out' THEN amount ELSE 0 END), 0)
        - COALESCE(SUM(CASE WHEN transaction_type = 'refund' THEN amount ELSE 0 END), 0)
      )::numeric(10,2) AS expected
    FROM pos_transactions
    WHERE session_id = ${sessionId}
  `);

  const [row] = result.rows as Array<{
    sales: string;
    cash_in: string;
    cash_out: string;
    refunds: string;
    expected: string;
  }>;

  return {
    sales: row?.sales ?? '0.00',
    cashIn: row?.cash_in ?? '0.00',
    cashOut: row?.cash_out ?? '0.00',
    refunds: row?.refunds ?? '0.00',
    expected: row?.expected ?? openingBalance,
  };
}

export async function updateExpectedBalanceSnapshot(tx: any, sessionId: number, expected: string): Promise<void> {
  await tx.execute(sql`
    UPDATE pos_sessions
    SET expected_balance = ${expected}::numeric(10,2)
    WHERE id = ${sessionId}
  `);
}

export function computeExpectedFromLedger(openingBalance: string, events: LedgerEvent[]): string {
  const opening = normalizeMoneyInput(openingBalance);
  if (!opening) {
    throw new Error('Invalid opening balance');
  }

  let cents = opening.cents;

  for (const event of events) {
    const parsed = normalizeMoneyInput(event.amount);
    if (!parsed) {
      throw new Error(`Invalid ledger event amount for ${event.transactionType}`);
    }

    if (event.transactionType === 'sale' || event.transactionType === 'cash_in') {
      cents += parsed.cents;
      continue;
    }

    if (event.transactionType === 'cash_out' || event.transactionType === 'refund') {
      cents -= parsed.cents;
      continue;
    }

    // opening/closing are session lifecycle audit events and do not alter expected drawer cash.
  }

  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(cents);
  const whole = Math.floor(absolute / 100);
  const decimal = String(absolute % 100).padStart(2, '0');
  return `${sign}${String(whole)}.${decimal}`;
}
