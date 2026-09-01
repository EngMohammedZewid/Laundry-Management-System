import { NextRequest, NextResponse } from 'next/server';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { activityLogs, invoices, invoicePayments, posTransactions } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { compareNormalizedAmounts, isPositiveAmount, normalizeMoneyInput } from '@/lib/money';
import { canRefundFromPos, canUsePos, computeExpectedBalance, lockActiveSession, updateExpectedBalanceSnapshot } from '@/lib/pos';
import { detectRequestLocale, localizedActiveSessionRequiredError } from '@/lib/request-locale';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PAYMENT_METHODS = new Set(['cash', 'card', 'transfer', 'other']);

type MutationType = 'payment' | 'refund';

function computeInvoiceStatus(totalAmount: string, netPaidAmount: string): 'unpaid' | 'partial' | 'paid' {
  const comparison = compareNormalizedAmounts(netPaidAmount, totalAmount);
  if (comparison <= 0 && netPaidAmount === '0.00') return 'unpaid';
  if (comparison >= 0) return 'paid';
  return 'partial';
}

async function recalculateInvoiceFinancials(tx: any, invoiceId: number, totalAmount: string) {
  const result = await tx.execute(sql`
    SELECT (
      COALESCE(SUM(CASE WHEN is_refund = false THEN amount ELSE 0 END), 0)
      - COALESCE(SUM(CASE WHEN is_refund = true THEN amount ELSE 0 END), 0)
    )::numeric(10,2) AS net_paid
    FROM invoice_payments
    WHERE invoice_id = ${invoiceId}
  `);

  const netPaid = (result.rows[0] as { net_paid?: string } | undefined)?.net_paid ?? '0.00';

  const balanceResult = await tx.execute(sql`
    SELECT GREATEST(${totalAmount}::numeric(10,2) - ${netPaid}::numeric(10,2), 0)::numeric(10,2) AS balance_due
  `);

  const balanceDue = (balanceResult.rows[0] as { balance_due?: string } | undefined)?.balance_due ?? totalAmount;
  const paymentStatus = computeInvoiceStatus(totalAmount, netPaid);

  const [updatedInvoice] = await tx
    .update(invoices)
    .set({
      paidAmount: netPaid,
      balanceDue,
      paymentStatus,
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, invoiceId))
    .returning();

  return { updatedInvoice, netPaid, balanceDue, paymentStatus };
}

export async function POST(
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

    const locale = detectRequestLocale(request);
    const { id } = await params;
    const invoiceId = Number(id);

    if (!Number.isFinite(invoiceId) || invoiceId <= 0) {
      return NextResponse.json({ error: 'Valid invoice id is required' }, { status: 400 });
    }

    const body = await request.json();
    const mutationType = (body?.type || 'payment') as MutationType;
    const amount = normalizeMoneyInput(body?.amount);
    const paymentMethod = String(body?.paymentMethod || 'cash').toLowerCase();
    const notes = body?.notes ? String(body.notes).trim() : null;
    const refundedPaymentId = body?.refundedPaymentId ? Number(body.refundedPaymentId) : null;
    const idempotencyKey = String(body?.idempotencyKey || request.headers.get('x-idempotency-key') || '').trim();

    if (!amount || !isPositiveAmount(amount)) {
      return NextResponse.json({ error: 'Amount must be a positive number' }, { status: 400 });
    }

    if (!PAYMENT_METHODS.has(paymentMethod)) {
      return NextResponse.json({ error: 'Unsupported payment method' }, { status: 400 });
    }

    if (!UUID_PATTERN.test(idempotencyKey)) {
      return NextResponse.json({ error: 'A valid idempotency key is required' }, { status: 400 });
    }

    if (mutationType !== 'payment' && mutationType !== 'refund') {
      return NextResponse.json({ error: 'Invalid mutation type' }, { status: 400 });
    }

    if (mutationType === 'refund' && !canRefundFromPos(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (mutationType === 'refund' && (!refundedPaymentId || !Number.isFinite(refundedPaymentId) || refundedPaymentId <= 0)) {
      return NextResponse.json({ error: 'A valid refunded payment reference is required' }, { status: 400 });
    }

    const [existingReplay] = await db
      .select()
      .from(invoicePayments)
      .where(eq(invoicePayments.idempotencyKey, idempotencyKey))
      .limit(1);

    if (existingReplay) {
      const [invoice] = await db.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
      return NextResponse.json({ replayed: true, payment: existingReplay, invoice });
    }

    const result = await db.transaction(async (tx) => {
      const [invoice] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, invoiceId))
        .limit(1);

      if (!invoice) {
        throw new Error('INVOICE_NOT_FOUND');
      }

      let lockedSession: any = null;
      if (paymentMethod === 'cash') {
        lockedSession = await lockActiveSession(tx);
        if (!lockedSession) {
          throw new Error('ACTIVE_SESSION_REQUIRED');
        }
      }

      if (mutationType === 'payment') {
        if (compareNormalizedAmounts(amount.normalized, invoice.balanceDue.toString()) > 0) {
          throw new Error('PAYMENT_EXCEEDS_BALANCE');
        }
      }

      let linkedPosTransactionId: number | null = null;

      if (mutationType === 'refund') {
        const [originalPayment] = await tx
          .select()
          .from(invoicePayments)
          .where(eq(invoicePayments.id, refundedPaymentId!))
          .limit(1);

        if (!originalPayment || originalPayment.invoiceId !== invoiceId || originalPayment.isRefund) {
          throw new Error('INVALID_REFUND_REFERENCE');
        }

        const refundsResult = await tx.execute(sql`
          SELECT COALESCE(SUM(amount), 0)::numeric(10,2) AS refunded_amount
          FROM invoice_payments
          WHERE refunded_payment_id = ${originalPayment.id}
            AND is_refund = true
        `);

        const alreadyRefunded = (refundsResult.rows[0] as { refunded_amount?: string } | undefined)?.refunded_amount ?? '0.00';

        const remainingResult = await tx.execute(sql`
          SELECT GREATEST(${originalPayment.amount.toString()}::numeric(10,2) - ${alreadyRefunded}::numeric(10,2), 0)::numeric(10,2) AS remaining
        `);

        const remainingRefundable = (remainingResult.rows[0] as { remaining?: string } | undefined)?.remaining ?? '0.00';

        if (compareNormalizedAmounts(amount.normalized, remainingRefundable) > 0) {
          throw new Error('REFUND_EXCEEDS_REMAINING');
        }

        if (paymentMethod === 'cash') {
          const [refundTx] = await tx.insert(posTransactions).values({
            sessionId: lockedSession.id,
            transactionType: 'refund',
            amount: amount.normalized,
            description: notes || 'Invoice refund',
            reference: `invoice:${invoice.invoiceNumber};payment:${originalPayment.id}`,
            idempotencyKey,
            invoiceId,
            orderId: invoice.orderId,
            createdById: user.id,
          }).returning();

          linkedPosTransactionId = refundTx.id;

          const expectedSummary = await computeExpectedBalance(tx, lockedSession.id, lockedSession.opening_balance);
          await updateExpectedBalanceSnapshot(tx, lockedSession.id, expectedSummary.expected);
        }

        const insertedRefundPayment = await tx.insert(invoicePayments).values({
          invoiceId,
          amount: amount.normalized,
          paymentMethod: paymentMethod as any,
          notes,
          isRefund: true,
          refundedPaymentId: originalPayment.id,
          idempotencyKey,
          posTransactionId: linkedPosTransactionId,
          createdById: user.id,
        }).returning();

        const refundPayment = Array.isArray(insertedRefundPayment)
          ? insertedRefundPayment[0]
          : (insertedRefundPayment as any).rows?.[0];

        if (!refundPayment) {
          throw new Error('FAILED_TO_CREATE_REFUND_PAYMENT');
        }

        const recalculated = await recalculateInvoiceFinancials(tx, invoice.id, invoice.totalAmount.toString());

        await tx.insert(activityLogs).values({
          userId: user.id,
          action: 'refund_invoice_payment',
          entityType: 'invoice_payment',
          entityId: refundPayment.id,
          details: {
            invoiceId,
            invoiceNumber: invoice.invoiceNumber,
            refundedPaymentId: originalPayment.id,
            amount: amount.normalized,
            paymentMethod,
            idempotencyKey,
            posTransactionId: linkedPosTransactionId,
          },
        });

        return {
          replayed: false,
          payment: refundPayment,
          invoice: recalculated.updatedInvoice,
        };
      }

      if (paymentMethod === 'cash') {
        const [saleTx] = await tx.insert(posTransactions).values({
          sessionId: lockedSession.id,
          transactionType: 'sale',
          amount: amount.normalized,
          description: notes || 'Invoice payment',
          reference: `invoice:${invoice.invoiceNumber}`,
          idempotencyKey,
          invoiceId,
          orderId: invoice.orderId,
          createdById: user.id,
        }).returning();

        linkedPosTransactionId = saleTx.id;

        const expectedSummary = await computeExpectedBalance(tx, lockedSession.id, lockedSession.opening_balance);
        await updateExpectedBalanceSnapshot(tx, lockedSession.id, expectedSummary.expected);
      }

      const [payment] = await tx.insert(invoicePayments).values({
        invoiceId,
        amount: amount.normalized,
        paymentMethod: paymentMethod as any,
        notes,
        isRefund: false,
        refundedPaymentId: null,
        idempotencyKey,
        posTransactionId: linkedPosTransactionId,
        createdById: user.id,
      }).returning();

      const recalculated = await recalculateInvoiceFinancials(tx, invoice.id, invoice.totalAmount.toString());

      await tx.insert(activityLogs).values({
        userId: user.id,
        action: 'create_invoice_payment',
        entityType: 'invoice_payment',
        entityId: payment.id,
        details: {
          invoiceId,
          invoiceNumber: invoice.invoiceNumber,
          amount: amount.normalized,
          paymentMethod,
          idempotencyKey,
          posTransactionId: linkedPosTransactionId,
        },
      });

      return {
        replayed: false,
        payment,
        invoice: recalculated.updatedInvoice,
      };
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === 'INVOICE_NOT_FOUND') {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }

    if (error instanceof Error && error.message === 'ACTIVE_SESSION_REQUIRED') {
      return NextResponse.json({ error: localizedActiveSessionRequiredError(detectRequestLocale(request)) }, { status: 409 });
    }

    if (error instanceof Error && error.message === 'PAYMENT_EXCEEDS_BALANCE') {
      return NextResponse.json({ error: 'Payment amount exceeds invoice balance due' }, { status: 400 });
    }

    if (error instanceof Error && error.message === 'INVALID_REFUND_REFERENCE') {
      return NextResponse.json({ error: 'Invalid refund payment reference' }, { status: 400 });
    }

    if (error instanceof Error && error.message === 'REFUND_EXCEEDS_REMAINING') {
      return NextResponse.json({ error: 'Refund amount exceeds remaining refundable amount' }, { status: 400 });
    }

    const dbError = error as { code?: string };
    if (dbError?.code === '23505') {
      return NextResponse.json({ error: 'This request was already processed.' }, { status: 409 });
    }

    console.error('Create invoice payment error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
