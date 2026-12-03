import { NextRequest, NextResponse } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { db, ensurePosColumns } from '@/db';
import { activityLogs, posSessions, posTransactions } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { canUsePos } from '@/lib/pos';
import { PosError } from '@/lib/pos-close';
import { evaluateClose } from '@/lib/pos-closing';
import { detectRequestLocale } from '@/lib/request-locale';

const MAX_REASON_LENGTH = 500;

/**
 * Close the drawer from a blind count by denomination.
 * Body: { cashCount: { "200": 3, "50": 2, ... }, varianceReason?: string }
 * - only the person who opened the drawer, or a manager/admin, may close it;
 * - a difference over the reason threshold needs a reason;
 * - a difference over the manager threshold needs a manager or admin.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const locale = detectRequestLocale(request);

  try {
    await ensurePosColumns();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!canUsePos(user)) {
      throw new PosError('FORBIDDEN', 403);
    }

    const sessionId = Number((await params).id);
    const body = await request.json().catch(() => null);
    const varianceReason = typeof body?.varianceReason === 'string' ? body.varianceReason.trim().slice(0, MAX_REASON_LENGTH) : '';

    const result = await db.transaction(async (tx) => {
      const evaluation = await evaluateClose(tx, { sessionId, user, cashCount: body?.cashCount });

      if (!evaluation.allowed) {
        throw new PosError('MANAGER_REQUIRED', 403);
      }
      if (evaluation.requirement !== 'none' && !varianceReason) {
        throw new PosError('REASON_REQUIRED', 400);
      }

      const { session, count, summary, variance } = evaluation;

      const [closingTransaction] = await tx.insert(posTransactions).values({
        sessionId: session.id,
        transactionType: 'closing',
        amount: count.total,
        description: 'Closing balance audit event',
        reference: null,
        idempotencyKey: null,
        createdById: user.id,
      }).returning();

      const [updatedSession] = await tx
        .update(posSessions)
        .set({
          expectedBalance: summary.expected,
          closingBalance: count.total,
          variance,
          cashCount: count.counts,
          varianceReason: varianceReason || null,
          isOpen: false,
          // Database clock, like opened_at and every default timestamp: the column has no
          // timezone and the database runs on local time, while a JS Date is written as UTC.
          // Mixing the two made sessions look closed before they opened and cut the Z
          // report's card/transfer window short.
          closedAt: sql`now()`,
        })
        .where(eq(posSessions.id, session.id))
        .returning();

      await tx.insert(activityLogs).values({
        userId: user.id,
        action: 'close_pos_session',
        entityType: 'pos_session',
        entityId: session.id,
        details: {
          sessionNumber: session.session_number,
          expectedBalance: summary.expected,
          actualClosingBalance: count.total,
          variance,
          varianceReason: varianceReason || null,
          cashCount: count.counts,
          transactionId: closingTransaction.id,
        },
      });

      return { session: updatedSession, closingTransaction, summary };
    });

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof PosError) {
      return NextResponse.json({ error: error.messageFor(locale), code: error.code }, { status: error.status });
    }
    console.error('Close POS session error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
