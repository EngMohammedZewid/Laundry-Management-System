import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { activityLogs, posSessions, posTransactions, users } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { isNonNegativeAmount, normalizeMoneyInput } from '@/lib/money';
import { canUsePos } from '@/lib/pos';
import { generateSessionNumber } from '@/lib/utils';
import { desc, eq } from 'drizzle-orm';

export async function GET() {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!canUsePos(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const [activeSession] = await db
      .select()
      .from(posSessions)
      .where(eq(posSessions.isOpen, true))
      .orderBy(desc(posSessions.openedAt))
      .limit(1);

    if (!activeSession) {
      return NextResponse.json({ session: null, transactions: [] });
    }

    const [openedBy] = await db
      .select({ id: users.id, fullName: users.fullName, username: users.username })
      .from(users)
      .where(eq(users.id, activeSession.userId))
      .limit(1);

    const transactions = await db
      .select({
        transaction: posTransactions,
        createdBy: users,
      })
      .from(posTransactions)
      .leftJoin(users, eq(posTransactions.createdById, users.id))
      .where(eq(posTransactions.sessionId, activeSession.id))
      .orderBy(desc(posTransactions.createdAt));

    return NextResponse.json({
      session: {
        ...activeSession,
        openedBy: openedBy || null,
      },
      transactions: transactions.map((row) => ({
        ...row.transaction,
        createdBy: row.createdBy ? { id: row.createdBy.id, fullName: row.createdBy.fullName, username: row.createdBy.username } : null,
      })),
    });
  } catch (error) {
    console.error('Get POS session error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!canUsePos(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json();
    const openingBalance = normalizeMoneyInput(body?.openingBalance);

    if (!openingBalance || !isNonNegativeAmount(openingBalance)) {
      return NextResponse.json({ error: 'Opening balance must be a non-negative number' }, { status: 400 });
    }

    const result = await db.transaction(async (tx) => {
      const [existingSession] = await tx
        .select({ id: posSessions.id })
        .from(posSessions)
        .where(eq(posSessions.isOpen, true))
        .limit(1);

      if (existingSession) {
        throw new Error('ACTIVE_SESSION_EXISTS');
      }

      const [session] = await tx.insert(posSessions).values({
        sessionNumber: generateSessionNumber(),
        userId: user.id,
        openingBalance: openingBalance.normalized,
        closingBalance: null,
        expectedBalance: openingBalance.normalized,
        variance: '0.00',
        isOpen: true,
        notes: null,
      }).returning();

      const [transaction] = await tx.insert(posTransactions).values({
        sessionId: session.id,
        transactionType: 'opening',
        amount: openingBalance.normalized,
        description: 'Opening balance',
        orderId: null,
        invoiceId: null,
        createdById: user.id,
      }).returning();

      await tx.insert(activityLogs).values({
        userId: user.id,
        action: 'open_pos_session',
        entityType: 'pos_session',
        entityId: session.id,
        details: { sessionNumber: session.sessionNumber, openingBalance: openingBalance.normalized },
      });

      return { session, transactions: [transaction] };
    });

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Error && error.message === 'ACTIVE_SESSION_EXISTS') {
      return NextResponse.json({ error: 'An active POS session already exists' }, { status: 409 });
    }

    const dbError = error as { code?: string };
    if (dbError?.code === '23505') {
      return NextResponse.json({ error: 'An active POS session already exists' }, { status: 409 });
    }

    console.error('Create POS session error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
