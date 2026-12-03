import { NextRequest, NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db, ensurePosColumns } from '@/db';
import { activityLogs, posSessions, posTransactions } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { compareNormalizedAmounts, isPositiveAmount, normalizeMoneyInput } from '@/lib/money';
import { canUsePos, computeExpectedBalance, lockActiveSession, updateExpectedBalanceSnapshot } from '@/lib/pos';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  try {
    await ensurePosColumns();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!canUsePos(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json();
    const amount = normalizeMoneyInput(body?.amount);
    const description = String(body?.description || '').trim();
    const reference = body?.reference ? String(body.reference).trim() : null;
    const idempotencyKey = String(body?.idempotencyKey || request.headers.get('x-idempotency-key') || '').trim();

    if (!amount || !isPositiveAmount(amount)) {
      return NextResponse.json({ error: 'Amount must be a positive number' }, { status: 400 });
    }

    if (!description) {
      return NextResponse.json({ error: 'Description is required' }, { status: 400 });
    }

    if (!UUID_PATTERN.test(idempotencyKey)) {
      return NextResponse.json({ error: 'A valid idempotency key is required' }, { status: 400 });
    }

    const existing = await db
      .select()
      .from(posTransactions)
      .where(and(eq(posTransactions.idempotencyKey, idempotencyKey), eq(posTransactions.transactionType, 'cash_out')))
      .limit(1);

    if (existing[0]) {
      const [session] = await db
        .select()
        .from(posSessions)
        .where(eq(posSessions.id, existing[0].sessionId))
        .limit(1);

      return NextResponse.json({ replayed: true, transaction: existing[0], session });
    }

    const result = await db.transaction(async (tx) => {
      const activeSession = await lockActiveSession(tx);
      if (!activeSession) {
        throw new Error('NO_ACTIVE_SESSION');
      }

      const summaryBefore = await computeExpectedBalance(tx, activeSession.id, activeSession.opening_balance);
      if (compareNormalizedAmounts(amount.normalized, summaryBefore.expected) > 0) {
        throw new Error('CASH_OUT_EXCEEDS_EXPECTED');
      }

      const [transaction] = await tx.insert(posTransactions).values({
        sessionId: activeSession.id,
        transactionType: 'cash_out',
        amount: amount.normalized,
        description,
        reference,
        idempotencyKey,
        createdById: user.id,
      }).returning();

      const summary = await computeExpectedBalance(tx, activeSession.id, activeSession.opening_balance);
      await updateExpectedBalanceSnapshot(tx, activeSession.id, summary.expected);

      const [updatedSession] = await tx
        .update(posSessions)
        .set({ expectedBalance: summary.expected })
        .where(eq(posSessions.id, activeSession.id))
        .returning();

      await tx.insert(activityLogs).values({
        userId: user.id,
        action: 'pos_cash_out',
        entityType: 'pos_transaction',
        entityId: transaction.id,
        details: {
          sessionId: activeSession.id,
          amount: amount.normalized,
          description,
          reference,
          idempotencyKey,
        },
      });

      return {
        replayed: false,
        transaction,
        session: updatedSession,
      };
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === 'NO_ACTIVE_SESSION') {
      return NextResponse.json({ error: 'An active POS session is required.' }, { status: 409 });
    }

    if (error instanceof Error && error.message === 'CASH_OUT_EXCEEDS_EXPECTED') {
      return NextResponse.json({ error: 'Cash out amount exceeds current expected cash balance.' }, { status: 400 });
    }

    const dbError = error as { code?: string };
    if (dbError?.code === '23505') {
      return NextResponse.json({ error: 'This request was already processed.' }, { status: 409 });
    }

    console.error('Create cash-out transaction error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
