import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db, ensurePosColumns } from '@/db';
import { posSessions, users } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { canUsePos } from '@/lib/pos';
import { canSeeExpectedCash } from '@/lib/pos-close';

export async function GET() {
  try {
    await ensurePosColumns();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!canUsePos(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    let query = db
      .select({
        session: posSessions,
        openedBy: users,
      })
      .from(posSessions)
      .leftJoin(users, eq(posSessions.userId, users.id));

    if (user.role === 'cashier') {
      query = query.where(eq(posSessions.userId, user.id)) as typeof query;
    }

    const sessions = await query.orderBy(desc(posSessions.openedAt));

    return NextResponse.json(
      sessions.map((row) => ({
        ...row.session,
        // Blind count: a cashier doesn't see the expected cash of a drawer that's still open.
        expectedBalance: row.session.isOpen && !canSeeExpectedCash(user) ? null : row.session.expectedBalance,
        openedBy: row.openedBy
          ? { id: row.openedBy.id, fullName: row.openedBy.fullName, username: row.openedBy.username }
          : null,
      }))
    );
  } catch (error) {
    console.error('Get POS sessions history error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
