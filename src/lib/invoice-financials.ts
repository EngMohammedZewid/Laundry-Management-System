import { eq, sql } from 'drizzle-orm';
import { activityLogs, invoicePayments, invoices, posTransactions } from '@/db/schema';
import { normalizeMoneyInput } from '@/lib/money';
import { computeExpectedBalance, updateExpectedBalanceSnapshot } from '@/lib/pos';

export interface InvoiceFinancialSummary {
  paidAmount: string;
  balanceDue: string;
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  netPaid: string;
}

export function computeInvoiceFinancialSummary(totalAmount: string, netPaidAmount: string): InvoiceFinancialSummary {
  const total = normalizeMoneyInput(totalAmount)?.normalized ?? '0.00';
  const netPaid = normalizeMoneyInput(netPaidAmount)?.normalized ?? '0.00';

  if (netPaid === '0.00') {
    return {
      paidAmount: '0.00',
      balanceDue: total,
      paymentStatus: 'unpaid',
      netPaid: '0.00',
    };
  }

  const comparison = compareAmounts(netPaid, total);
  if (comparison >= 0) {
    return {
      paidAmount: total,
      balanceDue: '0.00',
      paymentStatus: 'paid',
      netPaid: total,
    };
  }

  const balanceDue = subtractAmounts(total, netPaid);

  return {
    paidAmount: netPaid,
    balanceDue,
    paymentStatus: 'partial',
    netPaid,
  };
}

export function shouldCreateImmediateCashPayment(paymentMethod: string | null | undefined, paymentSubType?: string | null): boolean {
  const normalizedPaymentMethod = String(paymentMethod || '').trim().toLowerCase();
  const normalizedSubType = String(paymentSubType || 'pay_now').trim().toLowerCase();

  return normalizedPaymentMethod === 'cash' && normalizedSubType === 'pay_now';
}

export async function recalculateInvoiceFinancialsByPayments(tx: any, invoiceId: number, totalAmount: string): Promise<InvoiceFinancialSummary & { updatedInvoice: any }> {
  const result = await tx.execute(sql`
    SELECT (
      COALESCE(SUM(CASE WHEN is_refund = false THEN amount ELSE 0 END), 0)
      - COALESCE(SUM(CASE WHEN is_refund = true THEN amount ELSE 0 END), 0)
    )::numeric(10,2) AS net_paid
    FROM invoice_payments
    WHERE invoice_id = ${invoiceId}
  `);

  const netPaid = (result.rows[0] as { net_paid?: string } | undefined)?.net_paid ?? '0.00';
  const summary = computeInvoiceFinancialSummary(totalAmount, netPaid);

  const [updatedInvoice] = await tx
    .update(invoices)
    .set({
      paidAmount: summary.paidAmount,
      balanceDue: summary.balanceDue,
      paymentStatus: summary.paymentStatus,
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, invoiceId))
    .returning();

  return { ...summary, updatedInvoice };
}

export async function createInvoicePaymentRecord({
  tx,
  invoice,
  user,
  amount,
  paymentMethod,
  notes,
  idempotencyKey,
  lockedSession,
}: {
  tx: any;
  invoice: any;
  user: any;
  amount: string;
  paymentMethod: string;
  notes?: string | null;
  idempotencyKey: string;
  lockedSession?: { id: number; opening_balance: string } | null;
}): Promise<{ payment: any; posTransaction: any | null; invoice: any }> {
  const normalizedMethod = String(paymentMethod || 'cash').trim().toLowerCase();
  const normalizedAmount = normalizeMoneyInput(amount);

  if (!normalizedAmount || normalizedAmount.cents <= 0) {
    throw new Error('INVALID_PAYMENT_AMOUNT');
  }

  let linkedPosTransaction: any | null = null;

  if (normalizedMethod === 'cash') {
    if (!lockedSession) {
      throw new Error('ACTIVE_SESSION_REQUIRED');
    }

    const [saleTx] = await tx.insert(posTransactions).values({
      sessionId: lockedSession.id,
      transactionType: 'sale',
      amount: normalizedAmount.normalized,
      description: notes || 'Invoice payment',
      reference: `invoice:${invoice.invoiceNumber}`,
      idempotencyKey,
      invoiceId: invoice.id,
      orderId: invoice.orderId,
      createdById: user.id,
    }).returning();

    linkedPosTransaction = saleTx;

    const expectedSummary = await computeExpectedBalance(tx, lockedSession.id, lockedSession.opening_balance);
    await updateExpectedBalanceSnapshot(tx, lockedSession.id, expectedSummary.expected);
  }

  const [payment] = await tx.insert(invoicePayments).values({
    invoiceId: invoice.id,
    amount: normalizedAmount.normalized,
    paymentMethod: normalizedMethod as any,
    notes: notes || null,
    isRefund: false,
    refundedPaymentId: null,
    idempotencyKey,
    posTransactionId: linkedPosTransaction?.id ?? null,
    createdById: user.id,
  }).returning();

  const recalculated = await recalculateInvoiceFinancialsByPayments(tx, invoice.id, invoice.totalAmount.toString());

  await tx.insert(activityLogs).values({
    userId: user.id,
    action: 'create_invoice_payment',
    entityType: 'invoice_payment',
    entityId: payment.id,
    details: {
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      amount: normalizedAmount.normalized,
      paymentMethod: normalizedMethod,
      idempotencyKey,
      posTransactionId: linkedPosTransaction?.id ?? null,
    },
  });

  return {
    payment,
    posTransaction: linkedPosTransaction,
    invoice: recalculated.updatedInvoice,
  };
}

function compareAmounts(a: string, b: string): number {
  const left = normalizeMoneyInput(a);
  const right = normalizeMoneyInput(b);

  if (!left || !right) {
    throw new Error('Invalid normalized monetary amount comparison');
  }

  if (left.cents === right.cents) return 0;
  return left.cents > right.cents ? 1 : -1;
}

function subtractAmounts(a: string, b: string): string {
  const left = normalizeMoneyInput(a);
  const right = normalizeMoneyInput(b);

  if (!left || !right) {
    throw new Error('Invalid normalized monetary amount subtraction');
  }

  const resultCents = Math.max(0, left.cents - right.cents);
  return `${String(Math.floor(resultCents / 100))}.${String(resultCents % 100).padStart(2, '0')}`;
}
