/**
 * Cash drawer closing rules shared by the POS page and the POS API.
 * Pure functions only (no database), so they run in the browser and on the server.
 */

import type { AuthUser } from '@/lib/auth';
import { BUSINESS_TIMEZONE } from '@/lib/financial';

/** Egyptian banknotes and coins counted when closing the drawer, largest first. */
export const CASH_DENOMINATIONS = [200, 100, 50, 20, 10, 5, 1, 0.5, 0.25] as const;
export type CashDenomination = (typeof CASH_DENOMINATIONS)[number];

/** Above this absolute difference (EGP) the person closing must give a reason. */
export const VARIANCE_REASON_THRESHOLD = 20;
/** Above this absolute difference (EGP) only a manager or admin may close the drawer. */
export const VARIANCE_MANAGER_THRESHOLD = 200;

export type CashCount = Partial<Record<string, number>>;

export interface CashCountResult {
  /** Counts keyed by denomination, only valid whole counts kept. */
  counts: Record<string, number>;
  totalCents: number;
  total: string;
}

export function centsToAmount(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}

export function amountToCents(amount: string | number | null | undefined): number {
  const value = Number(amount ?? 0);
  return Number.isFinite(value) ? Math.round(value * 100) : 0;
}

/**
 * Totals a count of notes and coins. Returns null when any count is not a whole number
 * from 0 to 100000, or when an unknown denomination is sent.
 */
export function totalCashCount(count: unknown): CashCountResult | null {
  if (!count || typeof count !== 'object' || Array.isArray(count)) return null;

  const allowed = new Set(CASH_DENOMINATIONS.map(String));
  const counts: Record<string, number> = {};
  let totalCents = 0;

  for (const [denomination, rawQuantity] of Object.entries(count as Record<string, unknown>)) {
    if (!allowed.has(denomination)) return null;
    if (rawQuantity === '' || rawQuantity === null || rawQuantity === undefined) continue;

    const quantity = Number(rawQuantity);
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 100000) return null;
    if (quantity === 0) continue;

    counts[denomination] = quantity;
    totalCents += Math.round(Number(denomination) * 100) * quantity;
  }

  return { counts, totalCents, total: centsToAmount(totalCents) };
}

export type CloseRequirement = 'none' | 'reason' | 'manager';

/** What closing with this variance needs: nothing, a written reason, or a manager. */
export function closeRequirement(varianceCents: number): CloseRequirement {
  const absolute = Math.abs(varianceCents);
  if (absolute > VARIANCE_MANAGER_THRESHOLD * 100) return 'manager';
  if (absolute > VARIANCE_REASON_THRESHOLD * 100) return 'reason';
  return 'none';
}

export function isPosManager(user: Pick<AuthUser, 'role'> | null | undefined): boolean {
  return !!user && (user.role === 'admin' || user.role === 'manager');
}

/** The person who opened the drawer, or a manager/admin, may close it. */
export function canCloseSession(user: Pick<AuthUser, 'id' | 'role'> | null | undefined, sessionOwnerId: number): boolean {
  return !!user && (user.id === sessionOwnerId || isPosManager(user));
}

/**
 * Cashiers don't see the expected cash while the drawer is open, so the count at closing
 * is a real count and not a copy of the number on screen.
 */
export function canSeeExpectedCash(user: Pick<AuthUser, 'role'> | null | undefined): boolean {
  return isPosManager(user);
}

/** Calendar date (YYYY-MM-DD) in the shop's timezone. */
export function businessDate(date: Date | string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE }).format(typeof date === 'string' ? new Date(date) : date);
}

export type PosErrorCode =
  | 'NO_ACTIVE_SESSION'
  | 'ACTIVE_SESSION_EXISTS'
  | 'SESSION_NOT_FOUND'
  | 'SESSION_ALREADY_CLOSED'
  | 'NOT_SESSION_OWNER'
  | 'INVALID_OPENING_BALANCE'
  | 'INVALID_CASH_COUNT'
  | 'REASON_REQUIRED'
  | 'MANAGER_REQUIRED'
  | 'EXCEEDS_DRAWER'
  | 'FORBIDDEN';

export const POS_ERROR_MESSAGES: Record<PosErrorCode, { ar: string; en: string }> = {
  NO_ACTIVE_SESSION: { ar: 'الخزنة مقفولة. افتح جلسة نقطة البيع الأول.', en: 'The cash drawer is closed. Open a POS session first.' },
  ACTIVE_SESSION_EXISTS: { ar: 'فيه جلسة خزنة مفتوحة بالفعل.', en: 'A POS session is already open.' },
  SESSION_NOT_FOUND: { ar: 'الجلسة غير موجودة.', en: 'POS session not found.' },
  SESSION_ALREADY_CLOSED: { ar: 'الجلسة دي اتقفلت قبل كده.', en: 'This POS session is already closed.' },
  NOT_SESSION_OWNER: { ar: 'اللي فتح الخزنة أو مدير بس هو اللي يقدر يقفلها.', en: 'Only the person who opened the drawer, or a manager, can close it.' },
  INVALID_OPENING_BALANCE: { ar: 'الرصيد الافتتاحي لازم يكون رقم صحيح أكبر من أو يساوي صفر.', en: 'Opening balance must be a non-negative amount.' },
  INVALID_CASH_COUNT: { ar: 'عدد الفئات لازم يكون أرقام صحيحة.', en: 'Each count must be a whole number.' },
  REASON_REQUIRED: { ar: `الفرق أكبر من ${VARIANCE_REASON_THRESHOLD} ج.م، اكتب سبب الفرق.`, en: `The difference is over ${VARIANCE_REASON_THRESHOLD} EGP. Enter a reason.` },
  MANAGER_REQUIRED: { ar: `الفرق أكبر من ${VARIANCE_MANAGER_THRESHOLD} ج.م، لازم مدير هو اللي يقفل الخزنة.`, en: `The difference is over ${VARIANCE_MANAGER_THRESHOLD} EGP. A manager must close the drawer.` },
  EXCEEDS_DRAWER: { ar: 'المبلغ أكبر من الكاش الموجود في الخزنة.', en: 'The amount is more than the cash in the drawer.' },
  FORBIDDEN: { ar: 'ليس لديك صلاحية لهذا الإجراء.', en: 'You are not allowed to do this.' },
};

export class PosError extends Error {
  readonly code: PosErrorCode;
  readonly status: number;

  constructor(code: PosErrorCode, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }

  messageFor(locale: 'ar' | 'en'): string {
    return POS_ERROR_MESSAGES[this.code][locale];
  }
}
