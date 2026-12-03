import { NextRequest, NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { db, ensureFinancialTables } from '@/db';
import { getAuthUser } from '@/lib/auth';
import { BUSINESS_TIMEZONE, isCashierRole, resolveFinancialDateRange } from '@/lib/financial';

const MOVEMENT_TYPES = new Set([
  'customer_payment',
  'partial_customer_payment',
  'final_payment_on_delivery',
  'refund',
  'manual_operating_expense',
  'pos_cash_out_linked_expense',
  'worker_salary',
  'worker_advance',
]);

const PAYMENT_FILTERS = new Set(['all', 'cash', 'bank', 'wallet', 'other', 'none']);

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

    const requestedMovementType = String(request.nextUrl.searchParams.get('movementType') || 'all').trim();
    const movementType = requestedMovementType === 'all' || MOVEMENT_TYPES.has(requestedMovementType)
      ? requestedMovementType
      : 'all';

    const requestedPaymentFilter = String(request.nextUrl.searchParams.get('paymentMethod') || 'all').trim().toLowerCase();
    const paymentMethodFilter = PAYMENT_FILTERS.has(requestedPaymentFilter) ? requestedPaymentFilter : 'all';

    const search = String(request.nextUrl.searchParams.get('search') || '').trim().toLowerCase();
    const limitParam = Number(request.nextUrl.searchParams.get('limit') || 200);
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 500) : 200;

    const result = await db.execute(sql`
      WITH first_invoice_payments AS (
        SELECT invoice_id, MIN(payment_date) AS first_payment_date
        FROM invoice_payments
        WHERE is_refund = false
        GROUP BY invoice_id
      ),
      payment_ledger AS (
        SELECT
          ip.payment_date AS movement_date,
          CASE
            WHEN ip.is_refund = true THEN 'refund'
            WHEN o.payment_method = 'partial'
              AND ip.is_refund = false
              AND ip.payment_date = fp.first_payment_date
              AND ip.amount::numeric(10,2) < i.total_amount::numeric(10,2)
              THEN 'partial_customer_payment'
            WHEN o.payment_method = 'cash'
              AND o.payment_sub_type = 'pay_on_delivery'
              AND ip.is_refund = false
              THEN 'final_payment_on_delivery'
            ELSE 'customer_payment'
          END AS movement_type,
          CONCAT('INV-', i.invoice_number) AS reference,
          COALESCE(c.name, '-') AS details,
          LOWER(ip.payment_method::text) AS payment_method_raw,
          CASE
            WHEN LOWER(ip.payment_method::text) = 'cash' THEN 'cash'
            WHEN LOWER(ip.payment_method::text) IN ('transfer', 'instapay', 'bank_transfer', 'bank') THEN 'bank'
            WHEN LOWER(ip.payment_method::text) = 'wallet' THEN 'wallet'
            WHEN ip.payment_method IS NULL THEN 'none'
            ELSE 'other'
          END AS payment_method_group,
          CASE WHEN ip.is_refund = false THEN ip.amount::numeric(10,2) ELSE 0::numeric(10,2) END AS amount_in,
          CASE WHEN ip.is_refund = true THEN ip.amount::numeric(10,2) ELSE 0::numeric(10,2) END AS amount_out,
          u.full_name AS actor,
          COALESCE(ip.notes, '') AS notes,
          i.id AS invoice_id,
          o.id AS order_id
        FROM invoice_payments ip
        LEFT JOIN invoices i ON i.id = ip.invoice_id
        LEFT JOIN orders o ON o.id = i.order_id
        LEFT JOIN customers c ON c.id = i.customer_id
        LEFT JOIN users u ON u.id = ip.created_by_id
        LEFT JOIN first_invoice_payments fp ON fp.invoice_id = ip.invoice_id
        WHERE ip.payment_date >= (${range.startTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
          AND ip.payment_date < (${range.endTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
      ),
      expense_ledger AS (
        SELECT
          oe.expense_date AS movement_date,
          CASE
            WHEN LOWER(oe.payment_method) = 'cash' AND oe.pos_transaction_id IS NOT NULL THEN 'pos_cash_out_linked_expense'
            ELSE 'manual_operating_expense'
          END AS movement_type,
          CONCAT('EXP-', oe.id::text) AS reference,
          oe.description AS details,
          LOWER(oe.payment_method) AS payment_method_raw,
          CASE
            WHEN LOWER(oe.payment_method) = 'cash' THEN 'cash'
            WHEN LOWER(oe.payment_method) IN ('transfer', 'instapay', 'bank_transfer', 'bank') THEN 'bank'
            WHEN LOWER(oe.payment_method) = 'wallet' THEN 'wallet'
            ELSE 'other'
          END AS payment_method_group,
          0::numeric(10,2) AS amount_in,
          oe.amount::numeric(10,2) AS amount_out,
          u.full_name AS actor,
          CONCAT('POS TX #', COALESCE(oe.pos_transaction_id::text, '-')) AS notes,
          NULL::integer AS invoice_id,
          NULL::integer AS order_id
        FROM operating_expenses oe
        LEFT JOIN users u ON u.id = oe.created_by_id
        WHERE oe.expense_date >= (${range.startTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
          AND oe.expense_date < (${range.endTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
      ),
      worker_ledger AS (
        SELECT
          wt.transaction_date AS movement_date,
          CASE WHEN wt.transaction_type = 'wage' THEN 'worker_salary' ELSE 'worker_advance' END AS movement_type,
          CONCAT('WRK-', wt.id::text) AS reference,
          CONCAT(w.name, ' - ', COALESCE(wt.description, '')) AS details,
          NULL::text AS payment_method_raw,
          'none'::text AS payment_method_group,
          0::numeric(10,2) AS amount_in,
          wt.amount::numeric(10,2) AS amount_out,
          u.full_name AS actor,
          wt.transaction_type::text AS notes,
          NULL::integer AS invoice_id,
          NULL::integer AS order_id
        FROM worker_transactions wt
        LEFT JOIN workers w ON w.id = wt.worker_id
        LEFT JOIN users u ON u.id = wt.created_by_id
        WHERE wt.transaction_type IN ('wage', 'advance')
          AND wt.transaction_date >= (${range.startTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
          AND wt.transaction_date < (${range.endTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
      ),
      unified AS (
        SELECT * FROM payment_ledger
        UNION ALL
        SELECT * FROM expense_ledger
        UNION ALL
        SELECT * FROM worker_ledger
      )
      SELECT *
      FROM unified
      WHERE (
          ${movementType}::text = 'all'
          OR movement_type = ${movementType}
        )
        AND (
          ${paymentMethodFilter}::text = 'all'
          OR payment_method_group = ${paymentMethodFilter}
        )
        AND (
          ${search}::text = ''
          OR LOWER(COALESCE(reference, '')) LIKE '%' || ${search} || '%'
          OR LOWER(COALESCE(details, '')) LIKE '%' || ${search} || '%'
          OR LOWER(COALESCE(notes, '')) LIKE '%' || ${search} || '%'
        )
      ORDER BY movement_date DESC
      LIMIT ${limit}
    `);

    let rows = result.rows as Array<Record<string, unknown>>;

    if (restrictedCashier) {
      rows = rows.filter((row) => {
        const type = String(row.movement_type || '');
        return type === 'customer_payment'
          || type === 'partial_customer_payment'
          || type === 'final_payment_on_delivery'
          || type === 'refund'
          || type === 'pos_cash_out_linked_expense';
      });
    }

    return NextResponse.json({
      role: user.role,
      restricted: restrictedCashier,
      timezone: range.timezone,
      range: {
        preset: range.preset,
        startDate: range.startDate,
        endDate: range.endDate,
      },
      rows,
    });
  } catch (error) {
    console.error('Financial ledger error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
