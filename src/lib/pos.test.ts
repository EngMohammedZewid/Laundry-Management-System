import { describe, expect, it } from 'vitest';
import { computeExpectedFromLedger } from './pos';
import { computeInvoiceFinancialSummary, shouldCreateImmediateCashPayment } from './invoice-financials';
import { computeItemTotal, normalizeItemUnitPrice, resolveOrderItemUnitPrice } from './order-items';
import { normalizeWorkerAssignmentIds, normalizeAssignmentStage, resolveAssignmentStage, isActiveAssignment } from './order-workers';

describe('computeInvoiceFinancialSummary', () => {
  it('marks a full cash pay-now invoice as paid with a real payment amount', () => {
    const summary = computeInvoiceFinancialSummary('500.00', '500.00');

    expect(summary).toEqual({
      paidAmount: '500.00',
      balanceDue: '0.00',
      paymentStatus: 'paid',
      netPaid: '500.00',
    });
  });

  it('keeps a pay-on-delivery cash invoice unpaid when no payment exists', () => {
    const summary = computeInvoiceFinancialSummary('500.00', '0.00');

    expect(summary).toEqual({
      paidAmount: '0.00',
      balanceDue: '500.00',
      paymentStatus: 'unpaid',
      netPaid: '0.00',
    });
  });

  it('treats cash pay-now as an immediate collection intent', () => {
    expect(shouldCreateImmediateCashPayment('cash', 'pay_now')).toBe(true);
    expect(shouldCreateImmediateCashPayment('cash', 'pay_on_delivery')).toBe(false);
    expect(shouldCreateImmediateCashPayment('partial', 'pay_now')).toBe(false);
  });

  it('keeps a partial down payment as a real collected amount, not an unpaid invoice', () => {
    const summary = computeInvoiceFinancialSummary('1000.00', '300.00');

    expect(summary).toEqual({
      paidAmount: '300.00',
      balanceDue: '700.00',
      paymentStatus: 'partial',
      netPaid: '300.00',
    });
  });
});

describe('computeExpectedFromLedger', () => {
  it('computes approved invariant: 500 + 1000 + 200 - 100 - 50 = 1550', () => {
    const result = computeExpectedFromLedger('500.00', [
      { transactionType: 'opening', amount: '500.00' },
      { transactionType: 'sale', amount: '1000.00' },
      { transactionType: 'cash_in', amount: '200.00' },
      { transactionType: 'cash_out', amount: '100.00' },
      { transactionType: 'refund', amount: '50.00' },
      { transactionType: 'closing', amount: '1550.00' },
    ]);

    expect(result).toBe('1550.00');
  });

  it('ignores opening and closing events in movement arithmetic', () => {
    const result = computeExpectedFromLedger('300.00', [
      { transactionType: 'opening', amount: '300.00' },
      { transactionType: 'closing', amount: '900.00' },
      { transactionType: 'sale', amount: '600.00' },
    ]);

    expect(result).toBe('900.00');
  });

  it('supports exact decimal-safe subtraction producing zero', () => {
    const result = computeExpectedFromLedger('10.10', [
      { transactionType: 'cash_out', amount: '10.10' },
    ]);

    expect(result).toBe('0.00');
  });
});

describe('order item calculations', () => {
  it('normalizes valid unit prices and clamps invalid values to zero', () => {
    expect(normalizeItemUnitPrice('25.75')).toBe(25.75);
    expect(normalizeItemUnitPrice('-5')).toBe(0);
    expect(normalizeItemUnitPrice('invalid')).toBe(0);
  });

  it('recalculates line totals from quantity and unit price', () => {
    expect(computeItemTotal(3, 25.5)).toBe(76.5);
    expect(computeItemTotal(0, 99)).toBe(0);
  });

  it('allows admin overrides but forces configured pricing for non-admin users', () => {
    expect(resolveOrderItemUnitPrice({ configuredPrice: 42, requestedUnitPrice: 60, isAdminUser: true })).toBe(60);
    expect(resolveOrderItemUnitPrice({ configuredPrice: 42, requestedUnitPrice: 999, isAdminUser: false })).toBe(42);
    expect(resolveOrderItemUnitPrice({ configuredPrice: 42, requestedUnitPrice: 'invalid', isAdminUser: true })).toBe(42);
  });

  it('deduplicates repeated worker assignment IDs before inserting them', () => {
    expect(normalizeWorkerAssignmentIds([4, 4, 7, 4, 9, 7])).toEqual([4, 7, 9]);
    expect(normalizeWorkerAssignmentIds([0, -2, '5', '5', '12'])).toEqual([5, 12]);
    expect(normalizeWorkerAssignmentIds([4, 5, 6], [4, 9])).toEqual([5, 6]);
  });

  it('normalizes stage names and maps worker roles to the workflow stages', () => {
    expect(normalizeAssignmentStage('Ironing')).toBe('ironing');
    expect(normalizeAssignmentStage('')).toBe('general');
    expect(resolveAssignmentStage('washer')).toBe('washing');
    expect(resolveAssignmentStage('ironer')).toBe('ironing');
    expect(resolveAssignmentStage('delivery', 'washing')).toBe('washing');
    expect(isActiveAssignment({ status: 'assigned' })).toBe(true);
    expect(isActiveAssignment({ status: 'completed' })).toBe(false);
  });
});
