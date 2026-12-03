import { describe, expect, it } from 'vitest';
import {
  canCloseSession,
  canSeeExpectedCash,
  centsToAmount,
  closeRequirement,
  businessDate,
  totalCashCount,
} from './pos-close';

describe('totalCashCount', () => {
  it('totals notes and coins in cents without float drift', () => {
    expect(totalCashCount({ '200': 3, '100': 4, '50': 2, '20': 1, '10': 2, '0.5': 3, '0.25': 1 })).toEqual({
      counts: { '200': 3, '100': 4, '50': 2, '20': 1, '10': 2, '0.5': 3, '0.25': 1 },
      totalCents: 114175,
      total: '1141.75',
    });
  });

  it('ignores empty fields and zero counts, and accepts numeric strings from inputs', () => {
    expect(totalCashCount({ '200': '', '100': '0', '50': '2' })).toEqual({ counts: { '50': 2 }, totalCents: 10000, total: '100.00' });
  });

  it('accepts an empty drawer', () => {
    expect(totalCashCount({})).toEqual({ counts: {}, totalCents: 0, total: '0.00' });
  });

  it.each([
    [{ '200': -1 }],
    [{ '200': 1.5 }],
    [{ '200': 'abc' }],
    [{ '7': 1 }],
    [{ '200': 100001 }],
    [null],
    [[1, 2]],
    ['200'],
  ])('rejects %j', (count) => {
    expect(totalCashCount(count)).toBeNull();
  });
});

describe('closeRequirement', () => {
  it.each([
    [0, 'none'],
    [2000, 'none'],
    [-2000, 'none'],
    [2001, 'reason'],
    [-2001, 'reason'],
    [20000, 'reason'],
    [-20001, 'manager'],
    [107000, 'manager'],
  ])('a difference of %i cents needs %s', (cents, expected) => {
    expect(closeRequirement(cents)).toBe(expected);
  });
});

describe('who may close and who sees the expected cash', () => {
  it('lets the opener or a manager/admin close, not another cashier', () => {
    expect(canCloseSession({ id: 5, role: 'cashier' }, 5)).toBe(true);
    expect(canCloseSession({ id: 6, role: 'cashier' }, 5)).toBe(false);
    expect(canCloseSession({ id: 9, role: 'manager' }, 5)).toBe(true);
    expect(canCloseSession({ id: 1, role: 'admin' }, 5)).toBe(true);
    expect(canCloseSession(null, 5)).toBe(false);
  });

  it('hides the expected cash from cashiers only', () => {
    expect(canSeeExpectedCash({ role: 'cashier' })).toBe(false);
    expect(canSeeExpectedCash({ role: 'manager' })).toBe(true);
    expect(canSeeExpectedCash({ role: 'admin' })).toBe(true);
  });
});

describe('businessDate', () => {
  it('uses the shop timezone (Cairo) for the session number date', () => {
    // 21:30 UTC on Dec 2 is 23:30 in Cairo, still Dec 2; 22:30 UTC is 00:30 on Dec 3.
    expect(businessDate(new Date('2026-12-02T21:30:00Z'))).toBe('2026-12-02');
    expect(businessDate(new Date('2026-12-02T22:30:00Z'))).toBe('2026-12-03');
  });
});

describe('centsToAmount', () => {
  it('formats negative and positive cents', () => {
    expect(centsToAmount(-107000)).toBe('-1070.00');
    expect(centsToAmount(5)).toBe('0.05');
  });
});
