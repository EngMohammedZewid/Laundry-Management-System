import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { activityLogs, posSessions, posTransactions } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { normalizeMoneyInput } from '@/lib/money';
import { canUsePos, computeExpectedBalance, lockSessionById } from '@/lib/pos';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!canUsePos(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await params;
    const sessionId = Number(id);
    if (!Number.isFinite(sessionId) || sessionId <= 0) {
      return NextResponse.json({ error: 'Valid session id is required' }, { status: 400 });
    }

    const body = await request.json();
    const actualClosingBalance = normalizeMoneyInput(body?.actualClosingBalance);
    const notes = body?.notes ? String(body.notes).trim() : null;

    if (!actualClosingBalance) {
      return NextResponse.json({ error: 'Actual closing balance must be a valid non-negative amount' }, { status: 400 });
    }

    const result = await db.transaction(async (tx) => {
      const lockedSession = await lockSessionById(tx, sessionId);
      if (!lockedSession) {
        throw new Error('SESSION_NOT_FOUND');
      }

      if (!lockedSession.is_open) {
        throw new Error('SESSION_ALREADY_CLOSED');
      }

      const summary = await computeExpectedBalance(tx, lockedSession.id, lockedSession.opening_balance);

      const varianceResult = await tx.execute(sql`
        SELECT (${actualClosingBalance.normalized}::numeric(10,2) - ${summary.expected}::numeric(10,2))::numeric(10,2) AS variance
      `);

      const variance = (varianceResult.rows[0] as { variance: string } | undefined)?.variance ?? '0.00';

      const [closingTransaction] = await tx.insert(posTransactions).values({
        sessionId: lockedSession.id,
        transactionType: 'closing',
        amount: actualClosingBalance.normalized,
        description: 'Closing balance audit event',
        reference: null,
        idempotencyKey: null,
        createdById: user.id,
      }).returning();

      const [updatedSession] = await tx
        .update(posSessions)
        .set({
          expectedBalance: summary.expected,
          closingBalance: actualClosingBalance.normalized,
          variance,
          isOpen: false,
          closedAt: new Date(),
          notes: notes ?? lockedSession.notes,
        })
        .where(eq(posSessions.id, lockedSession.id))
        .returning();

      await tx.insert(activityLogs).values({
        userId: user.id,
        action: 'close_pos_session',
        entityType: 'pos_session',
        entityId: lockedSession.id,
        details: {
          sessionNumber: lockedSession.session_number,
          expectedBalance: summary.expected,
          actualClosingBalance: actualClosingBalance.normalized,
          variance,
          transactionId: closingTransaction.id,
        },
      });

      return {
        session: updatedSession,
        closingTransaction,
        summary,
      };
    });

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Error && error.message === 'SESSION_NOT_FOUND') {
      return NextResponse.json({ error: 'POS session not found' }, { status: 404 });
    }

    if (error instanceof Error && error.message === 'SESSION_ALREADY_CLOSED') {
      return NextResponse.json({ error: 'POS session is already closed' }, { status: 409 });
    }

    console.error('Close POS session error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
