import { NextRequest, NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { posSessions, posTransactions, users } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { canUsePos, computeExpectedBalance } from '@/lib/pos';

export async function GET(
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

    const [sessionRow] = await db
      .select({
        session: posSessions,
        openedBy: users,
      })
      .from(posSessions)
      .leftJoin(users, eq(posSessions.userId, users.id))
      .where(eq(posSessions.id, sessionId))
      .limit(1);

    if (!sessionRow?.session) {
      return NextResponse.json({ error: 'POS session not found' }, { status: 404 });
    }

    if (user.role === 'cashier' && sessionRow.session.userId !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const transactions = await db
      .select({
        transaction: posTransactions,
        createdBy: users,
      })
      .from(posTransactions)
      .leftJoin(users, eq(posTransactions.createdById, users.id))
      .where(eq(posTransactions.sessionId, sessionId))
      .orderBy(desc(posTransactions.createdAt));

    const summary = await db.transaction(async (tx) => {
      return computeExpectedBalance(tx, sessionRow.session.id, sessionRow.session.openingBalance);
    });

    return NextResponse.json({
      session: sessionRow.session,
      openedBy: sessionRow.openedBy ? {
        id: sessionRow.openedBy.id,
        fullName: sessionRow.openedBy.fullName,
        username: sessionRow.openedBy.username,
      } : null,
      transactions: transactions.map((row) => ({
        ...row.transaction,
        createdBy: row.createdBy ? {
          id: row.createdBy.id,
          fullName: row.createdBy.fullName,
          username: row.createdBy.username,
        } : null,
      })),
      summary,
    });
  } catch (error) {
    console.error('Get POS session details error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
