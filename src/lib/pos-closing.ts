import type { AuthUser } from '@/lib/auth';
import { computeExpectedBalance, lockSessionById, type PosSessionRow, type PosTransactionSummary } from '@/lib/pos';
import {
  PosError,
  amountToCents,
  canCloseSession,
  centsToAmount,
  closeRequirement,
  isPosManager,
  totalCashCount,
  type CashCountResult,
  type CloseRequirement,
} from '@/lib/pos-close';

export interface CloseEvaluation {
  session: PosSessionRow;
  count: CashCountResult;
  summary: PosTransactionSummary;
  variance: string;
  varianceCents: number;
  requirement: CloseRequirement;
  /** True when this user may close with this variance (a reason may still be needed). */
  allowed: boolean;
}

/**
 * Locks the session and compares the blind count with the expected cash. Used both to
 * preview the result after counting and to close for real, so both apply the same rules.
 */
export async function evaluateClose(
  tx: any,
  { sessionId, user, cashCount }: { sessionId: number; user: AuthUser; cashCount: unknown }
): Promise<CloseEvaluation> {
  if (!Number.isInteger(sessionId) || sessionId <= 0) {
    throw new PosError('SESSION_NOT_FOUND', 404);
  }

  const session = await lockSessionById(tx, sessionId);
  if (!session) {
    throw new PosError('SESSION_NOT_FOUND', 404);
  }
  if (!session.is_open) {
    throw new PosError('SESSION_ALREADY_CLOSED', 409);
  }
  if (!canCloseSession(user, Number(session.user_id))) {
    throw new PosError('NOT_SESSION_OWNER', 403);
  }

  const count = totalCashCount(cashCount);
  if (!count) {
    throw new PosError('INVALID_CASH_COUNT', 400);
  }

  const summary = await computeExpectedBalance(tx, session.id, session.opening_balance);
  const varianceCents = count.totalCents - amountToCents(summary.expected);
  const requirement = closeRequirement(varianceCents);

  return {
    session,
    count,
    summary,
    variance: centsToAmount(varianceCents),
    varianceCents,
    requirement,
    allowed: requirement !== 'manager' || isPosManager(user),
  };
}
