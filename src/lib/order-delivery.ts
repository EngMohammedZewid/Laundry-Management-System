import { and, eq, sql } from 'drizzle-orm';
import { activityLogs, invoicePayments, invoices, orders } from '@/db/schema';
import type { AuthUser } from '@/lib/auth';
import { createInvoicePaymentRecord } from '@/lib/invoice-financials';
import { lockActiveSession } from '@/lib/pos';

/**
 * Handing a finished order over to the customer.
 *
 * Every delivery path (the delivery queue page, the invoices page and the order status
 * route) goes through deliverOrder() so the same rules apply everywhere:
 * - only admin, manager and cashier may deliver;
 * - the order must be "completed" (ready) and not delivered yet;
 * - the invoice must have nothing left to pay, or the remaining balance is collected in
 *   the same transaction, so money is never taken for an order that then fails to deliver.
 */

export const DELIVERY_ROLES: AuthUser['role'][] = ['admin', 'manager', 'cashier'];
export const DELIVERY_PAYMENT_METHODS = ['cash', 'card', 'transfer', 'other'] as const;
export type DeliveryPaymentMethod = (typeof DELIVERY_PAYMENT_METHODS)[number];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_RECEIVER_NAME_LENGTH = 150;
const MAX_NOTES_LENGTH = 1000;

export function canDeliverOrders(user: AuthUser | null): boolean {
  return !!user && DELIVERY_ROLES.includes(user.role);
}

export type DeliveryErrorCode =
  | 'FORBIDDEN'
  | 'INVALID_INPUT'
  | 'ORDER_NOT_FOUND'
  | 'INVOICE_NOT_FOUND'
  | 'ORDER_NOT_READY'
  | 'ALREADY_DELIVERED'
  | 'OUTSTANDING_BALANCE'
  | 'ACTIVE_SESSION_REQUIRED'
  | 'CONFLICT';

const ERROR_DETAILS: Record<DeliveryErrorCode, { status: number; ar: string; en: string }> = {
  FORBIDDEN: { status: 403, ar: 'ليس لديك صلاحية تسليم الطلبات', en: 'You are not allowed to deliver orders' },
  INVALID_INPUT: { status: 400, ar: 'بيانات التسليم غير صحيحة', en: 'Invalid delivery details' },
  ORDER_NOT_FOUND: { status: 404, ar: 'الطلب غير موجود', en: 'Order not found' },
  INVOICE_NOT_FOUND: { status: 404, ar: 'لا توجد فاتورة لهذا الطلب', en: 'Invoice not found for this order' },
  ORDER_NOT_READY: { status: 400, ar: 'لا يمكن تسليم الطلب إلا بعد اكتمال التجهيز', en: 'The order can only be delivered once it is ready' },
  ALREADY_DELIVERED: { status: 409, ar: 'تم تسليم هذا الطلب مسبقاً', en: 'This order has already been delivered' },
  OUTSTANDING_BALANCE: { status: 409, ar: 'لا يمكن تسليم الطلب قبل تحصيل المبلغ المتبقي', en: 'Collect the remaining balance before delivering the order' },
  ACTIVE_SESSION_REQUIRED: { status: 409, ar: 'يجب فتح جلسة نقاط بيع قبل تحصيل دفعة نقدية', en: 'Open a POS session before collecting a cash payment' },
  CONFLICT: { status: 409, ar: 'تغيّرت حالة الطلب، حدّث الصفحة وحاول مرة أخرى', en: 'The order changed, refresh and try again' },
};

export class DeliveryError extends Error {
  readonly code: DeliveryErrorCode;
  readonly status: number;

  constructor(code: DeliveryErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
    this.status = ERROR_DETAILS[code].status;
  }

  messageFor(locale: 'ar' | 'en'): string {
    return ERROR_DETAILS[this.code][locale];
  }
}

export interface DeliveryInput {
  receivedByName?: string | null;
  deliveryNotes?: string | null;
  /** Collect the full remaining balance as part of the handover. */
  payment?: { method: DeliveryPaymentMethod; idempotencyKey: string } | null;
}

/** Validates the JSON body sent by the delivery screens. A missing body means "no extras". */
export function parseDeliveryInput(body: unknown): DeliveryInput {
  if (body === null || body === undefined) {
    return {};
  }
  if (typeof body !== 'object') {
    throw new DeliveryError('INVALID_INPUT', 'body must be an object');
  }

  const raw = body as Record<string, unknown>;
  const receivedByName = typeof raw.receivedByName === 'string' ? raw.receivedByName.trim() : '';
  const deliveryNotes = typeof raw.deliveryNotes === 'string' ? raw.deliveryNotes.trim() : '';

  if (receivedByName.length > MAX_RECEIVER_NAME_LENGTH || deliveryNotes.length > MAX_NOTES_LENGTH) {
    throw new DeliveryError('INVALID_INPUT', 'text too long');
  }

  let payment: DeliveryInput['payment'] = null;
  if (raw.payment !== undefined && raw.payment !== null) {
    const rawPayment = raw.payment as Record<string, unknown>;
    const method = String(rawPayment.method || '').toLowerCase();
    const idempotencyKey = String(rawPayment.idempotencyKey || '');

    if (!(DELIVERY_PAYMENT_METHODS as readonly string[]).includes(method)) {
      throw new DeliveryError('INVALID_INPUT', 'unsupported payment method');
    }
    if (!UUID_PATTERN.test(idempotencyKey)) {
      throw new DeliveryError('INVALID_INPUT', 'payment needs a UUID idempotency key');
    }
    payment = { method: method as DeliveryPaymentMethod, idempotencyKey };
  }

  return {
    receivedByName: receivedByName || null,
    deliveryNotes: deliveryNotes || null,
    payment,
  };
}

/**
 * Delivers one order inside the caller's transaction. Locks the order and its invoice,
 * optionally collects the remaining balance, then marks the order delivered.
 */
export async function deliverOrder(
  tx: any,
  { orderId, user, input }: { orderId: number; user: AuthUser; input: DeliveryInput }
) {
  if (!canDeliverOrders(user)) {
    throw new DeliveryError('FORBIDDEN');
  }
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new DeliveryError('INVALID_INPUT', 'order id');
  }

  // Lock the order row first, then its invoice, so concurrent deliveries or payments wait.
  const lockedOrder = await tx.execute(sql`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`);
  if (!lockedOrder.rows?.length) {
    throw new DeliveryError('ORDER_NOT_FOUND');
  }
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);

  if (order.status === 'delivered' || order.deliveredAt) {
    throw new DeliveryError('ALREADY_DELIVERED');
  }
  if (order.status !== 'completed') {
    throw new DeliveryError('ORDER_NOT_READY');
  }

  const lockedInvoice = await tx.execute(sql`SELECT id FROM invoices WHERE order_id = ${orderId} ORDER BY id LIMIT 1 FOR UPDATE`);
  if (!lockedInvoice.rows?.length) {
    throw new DeliveryError('INVOICE_NOT_FOUND');
  }
  let [invoice] = await tx.select().from(invoices).where(eq(invoices.id, Number(lockedInvoice.rows[0].id))).limit(1);

  let collectedPayment: any = null;
  const balanceDue = Number(invoice.balanceDue || 0);

  if (balanceDue > 0 && input.payment) {
    // A retried request with the same key must not charge twice.
    const [existing] = await tx
      .select()
      .from(invoicePayments)
      .where(eq(invoicePayments.idempotencyKey, input.payment.idempotencyKey))
      .limit(1);

    if (!existing) {
      let lockedSession = null;
      if (input.payment.method === 'cash') {
        lockedSession = await lockActiveSession(tx);
        if (!lockedSession) {
          throw new DeliveryError('ACTIVE_SESSION_REQUIRED');
        }
      }

      const result = await createInvoicePaymentRecord({
        tx,
        invoice,
        user,
        amount: invoice.balanceDue.toString(),
        paymentMethod: input.payment.method,
        notes: `Collected at delivery of order ${order.orderNumber}`,
        idempotencyKey: input.payment.idempotencyKey,
        lockedSession,
      });
      collectedPayment = result.payment;
      invoice = result.invoice;
    }
  }

  if (Number(invoice.balanceDue || 0) > 0) {
    throw new DeliveryError('OUTSTANDING_BALANCE');
  }

  const deliveredAt = new Date();
  const [updatedOrder] = await tx
    .update(orders)
    .set({
      status: 'delivered',
      deliveredAt,
      deliveredById: user.id,
      receivedByName: input.receivedByName ?? null,
      deliveryNotes: input.deliveryNotes ?? null,
      // The invoice is fully paid at this point; keep the order's own payment fields in step.
      paymentStatus: 'paid',
      remainingBalance: '0.00',
      updatedAt: deliveredAt,
    })
    .where(and(eq(orders.id, orderId), eq(orders.status, 'completed')))
    .returning();

  if (!updatedOrder) {
    throw new DeliveryError('CONFLICT');
  }

  await tx.insert(activityLogs).values({
    userId: user.id,
    action: 'deliver_order',
    entityType: 'order',
    entityId: updatedOrder.id,
    details: {
      orderNumber: updatedOrder.orderNumber,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      deliveryMethod: updatedOrder.deliveryMethod,
      receivedByName: updatedOrder.receivedByName,
      collectedPaymentId: collectedPayment?.id ?? null,
      collectedAmount: collectedPayment?.amount ?? null,
      collectedPaymentMethod: collectedPayment?.paymentMethod ?? null,
      deliveredBy: { id: user.id, username: user.username, fullName: user.fullName },
      deliveredAt,
    },
  });

  return { order: updatedOrder, invoice, payment: collectedPayment };
}
