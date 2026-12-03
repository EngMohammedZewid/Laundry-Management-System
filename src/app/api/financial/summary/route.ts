import { NextRequest, NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { db, ensureFinancialTables } from '@/db';
import { getAuthUser } from '@/lib/auth';
import { BUSINESS_TIMEZONE, isCashierRole, isManagementRole, resolveFinancialDateRange } from '@/lib/financial';

function asNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function GET(request: NextRequest) {
  try {
    await ensureFinancialTables();

    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (user.role === 'worker') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const restrictedCashier = isCashierRole(user.role);
    const range = resolveFinancialDateRange(request.nextUrl.searchParams, restrictedCashier);

    const [grossRevenueResult, actualCollectedResult, paymentMethodResult, refundsResult, outstandingResult, operatingExpensesResult, workerOutflowsResult] = await Promise.all([
      db.execute(sql`
        SELECT COALESCE(SUM(total_amount), 0)::text AS total
        FROM invoices
        WHERE created_at >= (${range.startTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
          AND created_at < (${range.endTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
      `),
      db.execute(sql`
        SELECT (
          COALESCE(SUM(CASE WHEN is_refund = false THEN amount ELSE 0 END), 0)
          -
          COALESCE(SUM(CASE WHEN is_refund = true THEN amount ELSE 0 END), 0)
        )::text AS total
        FROM invoice_payments
        WHERE payment_date >= (${range.startTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
          AND payment_date < (${range.endTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
      `),
      db.execute(sql`
        SELECT
          COALESCE(SUM(CASE WHEN is_refund = false AND lower(payment_method::text) = 'cash' THEN amount ELSE 0 END), 0)::text AS cash,
          COALESCE(SUM(CASE WHEN is_refund = false AND lower(payment_method::text) IN ('transfer', 'instapay', 'bank_transfer', 'bank') THEN amount ELSE 0 END), 0)::text AS bank,
          COALESCE(SUM(CASE WHEN is_refund = false AND lower(payment_method::text) = 'wallet' THEN amount ELSE 0 END), 0)::text AS wallet
        FROM invoice_payments
        WHERE payment_date >= (${range.startTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
          AND payment_date < (${range.endTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
      `),
      db.execute(sql`
        SELECT COALESCE(SUM(amount), 0)::text AS total
        FROM invoice_payments
        WHERE is_refund = true
          AND payment_date >= (${range.startTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
          AND payment_date < (${range.endTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
      `),
      db.execute(sql`
        SELECT COALESCE(SUM(balance_due), 0)::text AS total
        FROM invoices
        WHERE created_at >= (${range.startTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
          AND created_at < (${range.endTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
      `),
      db.execute(sql`
        SELECT COALESCE(SUM(amount), 0)::text AS total
        FROM operating_expenses
        WHERE expense_date >= (${range.startTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
          AND expense_date < (${range.endTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
      `),
      db.execute(sql`
        SELECT COALESCE(SUM(amount), 0)::text AS total
        FROM worker_transactions
        WHERE transaction_type IN ('wage', 'advance')
          AND transaction_date >= (${range.startTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
          AND transaction_date < (${range.endTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
      `),
    ]);

    const grossRevenue = asNumber((grossRevenueResult.rows[0] as { total?: string } | undefined)?.total);
    const refunds = asNumber((refundsResult.rows[0] as { total?: string } | undefined)?.total);
    const actualCollected = asNumber((actualCollectedResult.rows[0] as { total?: string } | undefined)?.total);
    const paymentMethodsRow = (paymentMethodResult.rows[0] as { cash?: string; bank?: string; wallet?: string } | undefined) || {};
    const cash = asNumber(paymentMethodsRow.cash);
    const bank = asNumber(paymentMethodsRow.bank);
    const wallet = asNumber(paymentMethodsRow.wallet);

    const response: Record<string, unknown> = {
      role: user.role,
      restricted: restrictedCashier,
      timezone: range.timezone,
      range: {
        preset: range.preset,
        startDate: range.startDate,
        endDate: range.endDate,
      },
      actualCollected,
      refunds,
      collectedByMethod: {
        cash,
        bank,
        wallet,
      },
    };

    if (isManagementRole(user.role)) {
      const outstanding = asNumber((outstandingResult.rows[0] as { total?: string } | undefined)?.total);
      const operatingExpenses = asNumber((operatingExpensesResult.rows[0] as { total?: string } | undefined)?.total);
      const workerSalariesAndAdvances = asNumber((workerOutflowsResult.rows[0] as { total?: string } | undefined)?.total);

      response.grossRevenue = grossRevenue;
      response.netRevenue = grossRevenue - refunds;
      response.outstanding = outstanding;
      response.operatingExpenses = operatingExpenses;
      response.workerSalariesAndAdvances = workerSalariesAndAdvances;
    }

    return NextResponse.json(response);
  } catch (error) {
    console.error('Financial summary error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
