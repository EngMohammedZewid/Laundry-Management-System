import { NextRequest, NextResponse } from 'next/server';
import { db, ensurePosColumns } from '@/db';
import { getAuthUser } from '@/lib/auth';
import { canUsePos } from '@/lib/pos';
import { PosError } from '@/lib/pos-close';
import { evaluateClose } from '@/lib/pos-closing';
import { detectRequestLocale } from '@/lib/request-locale';

/**
 * Step 2 of closing: after the blind count, show the expected cash, the difference and
 * what closing will require. Writes nothing.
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

    // Read-only: the short transaction only locks the session row while it reads,
    // so the numbers can't change mid-calculation; it commits without writing anything.
    const evaluation = await db.transaction((tx) => evaluateClose(tx, { sessionId, user, cashCount: body?.cashCount }));

    return NextResponse.json({
      counted: evaluation.count.total,
      expected: evaluation.summary.expected,
      variance: evaluation.variance,
      requirement: evaluation.requirement,
      allowed: evaluation.allowed,
      summary: evaluation.summary,
    });
  } catch (error) {
    if (error instanceof PosError) {
      return NextResponse.json({ error: error.messageFor(locale), code: error.code }, { status: error.status });
    }
    console.error('Preview POS close error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
