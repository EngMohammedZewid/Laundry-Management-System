import { sql } from 'drizzle-orm';
import { computeExpectedBalance } from '@/lib/pos';
import { amountToCents, centsToAmount } from '@/lib/pos-close';

export interface PosSessionReport {
  openingBalance: string;
  cashSales: string;
  cashIn: string;
  /** Cash taken out of the drawer: cash expenses and manual withdrawals. */
  cashOut: string;
  cashRefunds: string;
  /** Cash that should be in the drawer. Null when the viewer may not see it. */
  expectedCash: string | null;
  /** Payments taken by card, transfer or other methods; they never enter the drawer. */
  nonCash: { card: string; transfer: string; other: string; refunds: string; total: string };
  collectionsCount: number;
  counted: string | null;
  variance: string | null;
  cashCount: Record<string, number> | null;
  varianceReason: string | null;
}

interface SessionLike {
  id: number;
  openingBalance: string;
  openedAt: Date | string;
  closedAt: Date | string | null;
  closingBalance: string | null;
  variance: string | null;
  cashCount?: Record<string, number> | null;
  varianceReason?: string | null;
}

/**
 * Totals for one drawer session. Cash comes from the session's own ledger; card and
 * transfer payments come from invoice payments made while the session was open.
 */
export async function buildSessionReport(
  executor: any,
  session: SessionLike,
  { includeExpected }: { includeExpected: boolean }
): Promise<PosSessionReport> {
  const summary = await computeExpectedBalance(executor, session.id, session.openingBalance);

  // The window is read from the session row itself: both columns are timestamps without a
  // timezone written by the database, so comparing them in SQL avoids any offset shift.
  const nonCashResult = await executor.execute(sql`
    SELECT
      ip.payment_method,
      COALESCE(SUM(CASE WHEN ip.is_refund = false THEN ip.amount ELSE 0 END), 0)::numeric(10,2) AS paid,
      COALESCE(SUM(CASE WHEN ip.is_refund = true THEN ip.amount ELSE 0 END), 0)::numeric(10,2) AS refunded,
      COUNT(*) FILTER (WHERE ip.is_refund = false)::int AS payments
    FROM invoice_payments ip
    JOIN pos_sessions ps ON ps.id = ${session.id}
    WHERE ip.payment_method <> 'cash'
      AND ip.created_at >= ps.opened_at
      AND ip.created_at < COALESCE(ps.closed_at, now())
    GROUP BY ip.payment_method
  `);

  const nonCashCents = { card: 0, transfer: 0, other: 0, refunds: 0 };
  let nonCashPayments = 0;
  for (const row of nonCashResult.rows as Array<{ payment_method: string; paid: string; refunded: string; payments: number }>) {
    const bucket = row.payment_method === 'card' || row.payment_method === 'transfer' ? row.payment_method : 'other';
    nonCashCents[bucket] += amountToCents(row.paid);
    nonCashCents.refunds += amountToCents(row.refunded);
    nonCashPayments += Number(row.payments) || 0;
  }

  const cashSalesResult = await executor.execute(sql`
    SELECT COUNT(*)::int AS count FROM pos_transactions WHERE session_id = ${session.id} AND transaction_type = 'sale'
  `);
  const cashSalesCount = Number((cashSalesResult.rows[0] as { count?: number } | undefined)?.count ?? 0);

  return {
    openingBalance: session.openingBalance,
    cashSales: summary.sales,
    cashIn: summary.cashIn,
    cashOut: summary.cashOut,
    cashRefunds: summary.refunds,
    expectedCash: includeExpected ? summary.expected : null,
    nonCash: {
      card: centsToAmount(nonCashCents.card),
      transfer: centsToAmount(nonCashCents.transfer),
      other: centsToAmount(nonCashCents.other),
      refunds: centsToAmount(nonCashCents.refunds),
      total: centsToAmount(nonCashCents.card + nonCashCents.transfer + nonCashCents.other - nonCashCents.refunds),
    },
    collectionsCount: cashSalesCount + nonCashPayments,
    counted: session.closedAt ? session.closingBalance : null,
    variance: session.closedAt ? session.variance : null,
    cashCount: session.cashCount ?? null,
    varianceReason: session.varianceReason ?? null,
  };
}
