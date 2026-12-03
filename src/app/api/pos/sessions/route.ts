import { NextRequest, NextResponse } from 'next/server';
import { db, ensurePosColumns } from '@/db';
import { activityLogs, posSessions, posTransactions, users } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { isNonNegativeAmount, normalizeMoneyInput } from '@/lib/money';
import { canUsePos } from '@/lib/pos';
import { PosError, businessDate, canCloseSession, canSeeExpectedCash } from '@/lib/pos-close';
import { buildSessionReport } from '@/lib/pos-report';
import { BUSINESS_TIMEZONE } from '@/lib/financial';
import { detectRequestLocale } from '@/lib/request-locale';
import { desc, eq, like, sql } from 'drizzle-orm';

function posErrorResponse(error: unknown, locale: 'ar' | 'en') {
  if (error instanceof PosError) {
    return NextResponse.json({ error: error.messageFor(locale), code: error.code }, { status: error.status });
  }
  return null;
}

/**
 * The open drawer session with its transactions and running report. Cashiers get the
 * report without the expected cash, so their closing count stays blind. With no open
 * session, returns the last counted closing balance to prefill the next opening.
 */
export async function GET(request: NextRequest) {
  try {
    await ensurePosColumns();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!canUsePos(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const showExpected = canSeeExpectedCash(user);

    const [activeSession] = await db
      .select()
      .from(posSessions)
      .where(eq(posSessions.isOpen, true))
      .orderBy(desc(posSessions.openedAt))
      .limit(1);

    if (!activeSession) {
      const [lastClosed] = await db
        .select({ closingBalance: posSessions.closingBalance })
        .from(posSessions)
        .where(eq(posSessions.isOpen, false))
        .orderBy(desc(posSessions.closedAt))
        .limit(1);

      return NextResponse.json({
        session: null,
        transactions: [],
        report: null,
        lastClosingBalance: lastClosed?.closingBalance ?? null,
      });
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

    const report = await buildSessionReport(db, activeSession, { includeExpected: showExpected });

    // Business days are Cairo calendar days, whatever timezone the database session uses.
    const staleResult = await db.execute(sql`
      SELECT ((opened_at AT TIME ZONE ${BUSINESS_TIMEZONE}::text)::date
              < (now() AT TIME ZONE ${BUSINESS_TIMEZONE}::text)::date) AS stale
      FROM pos_sessions WHERE id = ${activeSession.id}
    `);
    const isStale = Boolean((staleResult.rows[0] as { stale?: boolean } | undefined)?.stale);

    return NextResponse.json({
      session: {
        ...activeSession,
        expectedBalance: showExpected ? activeSession.expectedBalance : null,
        openedBy: openedBy || null,
        isStale,
        canClose: canCloseSession(user, activeSession.userId),
      },
      transactions: transactions.map((row) => ({
        ...row.transaction,
        createdBy: row.createdBy ? { id: row.createdBy.id, fullName: row.createdBy.fullName, username: row.createdBy.username } : null,
      })),
      report,
      canSeeExpected: showExpected,
    });
  } catch (error) {
    console.error('Get POS session error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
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

    const body = await request.json().catch(() => null);
    const openingBalance = normalizeMoneyInput(body?.openingBalance);

    if (!openingBalance || !isNonNegativeAmount(openingBalance)) {
      throw new PosError('INVALID_OPENING_BALANCE', 400);
    }

    const result = await db.transaction(async (tx) => {
      const [existingSession] = await tx
        .select({ id: posSessions.id })
        .from(posSessions)
        .where(eq(posSessions.isOpen, true))
        .limit(1);

      if (existingSession) {
        throw new PosError('ACTIVE_SESSION_EXISTS', 409);
      }

      // Sequential per business day: POS-261203-01, POS-261203-02, ...
      const prefix = `POS-${businessDate(new Date()).slice(2).replace(/-/g, '')}-`;
      const [{ value: openedToday }] = await tx
        .select({ value: sql<number>`count(*)::int` })
        .from(posSessions)
        .where(like(posSessions.sessionNumber, `${prefix}%`));
      const sessionNumber = `${prefix}${String(openedToday + 1).padStart(2, '0')}`;

      const [session] = await tx.insert(posSessions).values({
        sessionNumber,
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
    const known = posErrorResponse(error, locale);
    if (known) return known;

    // The unique index on the open session catches a second drawer opened at the same moment.
    const dbError = error as { code?: string; cause?: { code?: string } };
    if (dbError?.code === '23505' || dbError?.cause?.code === '23505') {
      return posErrorResponse(new PosError('ACTIVE_SESSION_EXISTS', 409), locale)!;
    }

    console.error('Create POS session error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
