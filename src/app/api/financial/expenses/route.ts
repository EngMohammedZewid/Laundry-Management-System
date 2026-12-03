import { NextRequest, NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { db, ensureFinancialTables } from '@/db';
import { activityLogs, operatingExpenses, posTransactions } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { BUSINESS_TIMEZONE, isManagementRole, resolveFinancialDateRange } from '@/lib/financial';
import { compareNormalizedAmounts, normalizeMoneyInput } from '@/lib/money';
import { computeExpectedBalance, lockActiveSession, updateExpectedBalanceSnapshot } from '@/lib/pos';
import { POS_ERROR_MESSAGES } from '@/lib/pos-close';
import { detectRequestLocale } from '@/lib/request-locale';

const ALLOWED_EXPENSE_METHODS = new Set(['cash', 'transfer', 'instapay', 'bank_transfer', 'wallet']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  try {
    await ensureFinancialTables();

    const user = await getAuthUser();
    if (!user || !isManagementRole(user.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const range = resolveFinancialDateRange(request.nextUrl.searchParams);

    const result = await db.execute(sql`
      SELECT
        oe.*,
        pt.id AS linked_pos_transaction_id,
        pt.session_id AS linked_pos_session_id,
        pt.transaction_type AS linked_pos_transaction_type,
        pt.amount AS linked_pos_amount,
        pt.reference AS linked_pos_reference
      FROM operating_expenses oe
      LEFT JOIN pos_transactions pt ON pt.id = oe.pos_transaction_id
      WHERE oe.expense_date >= (${range.startTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
        AND oe.expense_date < (${range.endTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text)
      ORDER BY oe.expense_date DESC, oe.id DESC
    `);

    return NextResponse.json({
      role: user.role,
      range: {
        preset: range.preset,
        startDate: range.startDate,
        endDate: range.endDate,
      },
      rows: result.rows,
    });
  } catch (error) {
    console.error('Operating expenses fetch error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    await ensureFinancialTables();

    const user = await getAuthUser();
    if (!user || !isManagementRole(user.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json();

    const amount = normalizeMoneyInput(body?.amount);
    const paymentMethod = String(body?.paymentMethod || '').trim().toLowerCase();
    const description = String(body?.description || '').trim();
    const expenseDateRaw = String(body?.expenseDate || '').trim();
    const idempotencyKey = String(body?.idempotencyKey || '').trim();

    if (!amount || amount.cents <= 0) {
      return NextResponse.json({ error: 'Amount must be a positive number' }, { status: 400 });
    }

    if (!ALLOWED_EXPENSE_METHODS.has(paymentMethod)) {
      return NextResponse.json({ error: 'Invalid payment method' }, { status: 400 });
    }

    if (!description) {
      return NextResponse.json({ error: 'Description is required' }, { status: 400 });
    }

    const normalizedDate = /^\d{4}-\d{2}-\d{2}$/.test(expenseDateRaw)
      ? expenseDateRaw
      : (/^\d{4}-\d{2}-\d{2}T/.test(expenseDateRaw) ? expenseDateRaw.slice(0, 10) : '');

    if (!normalizedDate) {
      return NextResponse.json({ error: 'A valid expense date is required' }, { status: 400 });
    }

    const expenseTimestamp = `${normalizedDate} 12:00:00`;

    if (paymentMethod === 'cash' && !UUID_PATTERN.test(idempotencyKey)) {
      return NextResponse.json({ error: 'A valid idempotency key is required for cash expense' }, { status: 400 });
    }

    const result = await db.transaction(async (tx) => {
      let linkedPosTransaction: any = null;

      if (paymentMethod === 'cash') {
        const activeSession = await lockActiveSession(tx);
        if (!activeSession) {
          throw new Error('ACTIVE_SESSION_REQUIRED');
        }

        // Same rule as a manual cash-out: you can't take out more cash than the drawer holds.
        const drawer = await computeExpectedBalance(tx, activeSession.id, activeSession.opening_balance);
        if (compareNormalizedAmounts(amount.normalized, drawer.expected) > 0) {
          throw new Error('EXCEEDS_DRAWER');
        }

        const [cashOut] = await tx.insert(posTransactions).values({
          sessionId: activeSession.id,
          transactionType: 'cash_out',
          amount: amount.normalized,
          description,
          reference: `expense:${description.slice(0, 80)}`,
          idempotencyKey,
          createdById: user.id,
        }).returning();

        linkedPosTransaction = cashOut;

        const summary = await computeExpectedBalance(tx, activeSession.id, activeSession.opening_balance);
        await updateExpectedBalanceSnapshot(tx, activeSession.id, summary.expected);
      }

      const insertedExpense = await tx.execute(sql`
        INSERT INTO operating_expenses (
          amount,
          payment_method,
          description,
          expense_date,
          pos_transaction_id,
          created_by_id
        ) VALUES (
          ${amount.normalized}::numeric(10,2),
          ${paymentMethod},
          ${description},
          (${expenseTimestamp}::timestamp AT TIME ZONE ${BUSINESS_TIMEZONE}::text),
          ${linkedPosTransaction?.id ?? null},
          ${user.id}
        )
        RETURNING *
      `);
      const expense = insertedExpense.rows[0] as any;

      await tx.insert(activityLogs).values({
        userId: user.id,
        action: 'create_operating_expense',
        entityType: 'operating_expense',
        entityId: expense.id,
        details: {
          amount: amount.normalized,
          paymentMethod,
          expenseDate: expenseTimestamp,
          posTransactionId: linkedPosTransaction?.id ?? null,
        },
      });

      return { expense, posTransaction: linkedPosTransaction };
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const locale = detectRequestLocale(request);
    if (error instanceof Error && error.message === 'ACTIVE_SESSION_REQUIRED') {
      return NextResponse.json({ error: POS_ERROR_MESSAGES.NO_ACTIVE_SESSION[locale], code: 'NO_ACTIVE_SESSION' }, { status: 409 });
    }
    if (error instanceof Error && error.message === 'EXCEEDS_DRAWER') {
      return NextResponse.json({ error: POS_ERROR_MESSAGES.EXCEEDS_DRAWER[locale], code: 'EXCEEDS_DRAWER' }, { status: 400 });
    }

    const dbError = error as { code?: string };
    if (dbError?.code === '23505') {
      return NextResponse.json({ error: 'This request was already processed.' }, { status: 409 });
    }

    console.error('Create operating expense error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
