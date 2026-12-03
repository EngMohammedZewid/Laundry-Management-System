import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq } from 'drizzle-orm';
import { db, ensurePosColumns } from '@/db';
import { posSessions, posTransactions, users } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { canUsePos } from '@/lib/pos';
import { POS_ERROR_MESSAGES, canSeeExpectedCash } from '@/lib/pos-close';
import { buildSessionReport } from '@/lib/pos-report';
import { detectRequestLocale } from '@/lib/request-locale';

/**
 * X report (drawer still open) or Z report (closed) for one session.
 * Cashiers only see their own sessions, and never the expected cash while it's open.
 */
export async function GET(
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
      return NextResponse.json({ error: POS_ERROR_MESSAGES.FORBIDDEN[locale] }, { status: 403 });
    }

    const sessionId = Number((await params).id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return NextResponse.json({ error: POS_ERROR_MESSAGES.SESSION_NOT_FOUND[locale] }, { status: 404 });
    }

    const [row] = await db
      .select({ session: posSessions, openedBy: { id: users.id, fullName: users.fullName } })
      .from(posSessions)
      .leftJoin(users, eq(posSessions.userId, users.id))
      .where(eq(posSessions.id, sessionId))
      .limit(1);

    if (!row) {
      return NextResponse.json({ error: POS_ERROR_MESSAGES.SESSION_NOT_FOUND[locale] }, { status: 404 });
    }
    if (user.role === 'cashier' && row.session.userId !== user.id) {
      return NextResponse.json({ error: POS_ERROR_MESSAGES.FORBIDDEN[locale] }, { status: 403 });
    }

    const [closing] = await db
      .select({ fullName: users.fullName })
      .from(posTransactions)
      .leftJoin(users, eq(posTransactions.createdById, users.id))
      .where(and(eq(posTransactions.sessionId, sessionId), eq(posTransactions.transactionType, 'closing')))
      .orderBy(desc(posTransactions.createdAt))
      .limit(1);

    const includeExpected = !row.session.isOpen || canSeeExpectedCash(user);
    const report = await buildSessionReport(db, row.session, { includeExpected });

    return NextResponse.json({
      kind: row.session.isOpen ? 'X' : 'Z',
      session: {
        id: row.session.id,
        sessionNumber: row.session.sessionNumber,
        isOpen: row.session.isOpen,
        openedAt: row.session.openedAt,
        closedAt: row.session.closedAt,
        openedBy: row.openedBy,
        closedBy: closing ?? null,
      },
      report,
    });
  } catch (error) {
    console.error('Get POS session report error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
