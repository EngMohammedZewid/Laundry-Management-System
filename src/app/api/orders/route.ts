import { NextRequest, NextResponse } from 'next/server';
import { db, ensureOrderColumns } from '@/db';
import { orders, orderItems, customers, users, activityLogs, orderWorkers, workers, servicePricing, invoices, invoiceItems, services, items as catalogItems } from '@/db/schema';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { and, desc, eq, ilike, or } from 'drizzle-orm';
import { createInvoicePaymentRecord, shouldCreateImmediateCashPayment } from '@/lib/invoice-financials';
import { lockActiveSession } from '@/lib/pos';
import { detectRequestLocale, localizedActiveSessionRequiredError } from '@/lib/request-locale';
import { generateInvoiceNumber, generateOrderNumber } from '@/lib/utils';
import { resolveOrderItemUnitPrice } from '@/lib/order-items';

const ORDER_ITEM_MESSAGES = {
  INVALID_SELECTION: { ar: 'اختيار الخدمة أو الصنف غير صحيح.', en: 'Invalid service or item selection.' },
  INVALID_QUANTITY: { ar: 'الكمية لازم تكون رقم صحيح أكبر من صفر.', en: 'Quantity must be a whole number greater than 0.' },
  NOT_OFFERED: { ar: 'الخدمة دي مش متقدمة للصنف ده أو ملهاش سعر', en: 'This service is not offered or not priced for this item' },
  INACTIVE: { ar: 'الخدمة أو الصنف ده موقوف', en: 'This service or item is stopped' },
} as const;

/** A problem with one order line, reported to the cashier as 400 with the line's name. */
class OrderItemError extends Error {
  constructor(readonly code: keyof typeof ORDER_ITEM_MESSAGES, readonly line?: string) {
    super(code);
  }

  messageFor(locale: 'ar' | 'en'): string {
    const message = ORDER_ITEM_MESSAGES[this.code][locale];
    return this.line ? `${message}: ${this.line}` : message;
  }
}

export async function GET(request: NextRequest) {
  try {
    await ensureOrderColumns();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const search = searchParams.get('search');
    const status = searchParams.get('status');

    let query = db
      .select({
        order: orders,
        customer: customers,
        createdBy: users,
      })
      .from(orders)
      .leftJoin(customers, eq(orders.customerId, customers.id))
      .leftJoin(users, eq(orders.createdById, users.id));

    if (search) {
      query = query.where(
        or(
          ilike(orders.orderNumber, `%${search}%`),
          ilike(customers.name, `%${search}%`)
        )
      ) as any;
    }

    if (status) {
      query = query.where(eq(orders.status, status as any)) as any;
    }

    const result = await query.orderBy(desc(orders.createdAt));

    const enriched = await Promise.all(result.map(async (row) => {
      const assignments = await db
        .select({
          worker: workers,
          assignment: orderWorkers,
        })
        .from(orderWorkers)
        .leftJoin(workers, eq(orderWorkers.workerId, workers.id))
        .where(and(eq(orderWorkers.orderId, row.order.id), eq(orderWorkers.status, 'assigned')));

      const uniqueWorkers = new Map<number, any>();
      assignments.forEach((assignment) => {
        const worker = assignment.worker;
        if (worker && worker.id && !uniqueWorkers.has(worker.id)) {
          uniqueWorkers.set(worker.id, worker);
        }
      });

      return {
        ...row,
        assignedWorkers: Array.from(uniqueWorkers.values()),
      };
    }));

    return NextResponse.json(enriched);
  } catch (error) {
    console.error('Get orders error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const locale = detectRequestLocale(request);

  try {
    await ensureOrderColumns();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const {
      customerId,
      deliveryMethod,
      deliveryAddress,
      notes,
      discount,
      deliveryFee,
      workerId,
      predictedDeliveryDate,
      paymentMethod,
      paymentSubType,
      downPaymentAmount,
      remainingBalance,
      items: orderItemsData,
    } = body;

    if (!customerId || !orderItemsData || orderItemsData.length === 0) {
      return NextResponse.json(
        { error: 'Customer and at least one item are required' },
        { status: 400 }
      );
    }

    const normalizedOrderItems = await Promise.all(orderItemsData.map(async (item: any) => {
      const serviceId = Number(item.serviceId);
      const itemId = Number(item.itemId);
      const quantity = Number(item.quantity);

      if (!Number.isFinite(serviceId) || serviceId <= 0 || !Number.isFinite(itemId) || itemId <= 0) {
        throw new OrderItemError('INVALID_SELECTION');
      }

      if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isInteger(quantity)) {
        throw new OrderItemError('INVALID_QUANTITY');
      }

      const [priceRow] = await db
        .select({
          price: servicePricing.price,
          isOffered: servicePricing.isOffered,
          serviceActive: services.isActive,
          itemActive: catalogItems.isActive,
          serviceName: services.nameAr,
          itemName: catalogItems.nameAr,
        })
        .from(servicePricing)
        .innerJoin(services, eq(servicePricing.serviceId, services.id))
        .innerJoin(catalogItems, eq(servicePricing.itemId, catalogItems.id))
        .where(and(eq(servicePricing.serviceId, serviceId), eq(servicePricing.itemId, itemId)))
        .limit(1);

      // Only an offered price for an active service and an active item can be ordered,
      // and the price must be above zero (zero would sell the item for free).
      if (!priceRow || !priceRow.isOffered || Number(priceRow.price) <= 0) {
        throw new OrderItemError('NOT_OFFERED', priceRow ? `${priceRow.serviceName} - ${priceRow.itemName}` : undefined);
      }
      if (!priceRow.serviceActive || !priceRow.itemActive) {
        throw new OrderItemError('INACTIVE', `${priceRow.serviceName} - ${priceRow.itemName}`);
      }

      const defaultUnitPrice = Number(priceRow.price);
      const requestedUnitPrice = item.unitPrice;
      const finalUnitPrice = resolveOrderItemUnitPrice({
        configuredPrice: defaultUnitPrice,
        requestedUnitPrice,
        isAdminUser: isAdmin(user),
      });

      const finalTotalPrice = finalUnitPrice * quantity;

      return {
        serviceId,
        itemId,
        quantity,
        unitPrice: finalUnitPrice,
        totalPrice: finalTotalPrice,
        notes: item.notes || null,
      };
    }));

    const subtotal = normalizedOrderItems.reduce((sum, item) => sum + item.totalPrice, 0);

    const requestedDiscount = Number(discount || 0);
    const requestedDeliveryFee = Number(deliveryFee || 0);
    if (!Number.isFinite(requestedDiscount) || !Number.isFinite(requestedDeliveryFee)) {
      return NextResponse.json({ error: 'Discount and delivery fee must be valid numbers' }, { status: 400 });
    }
    // Same rule as the new-order form: the discount can never exceed the items subtotal.
    const discountAmount = Math.min(Math.max(0, requestedDiscount), subtotal);
    const deliveryFeeAmount = Math.max(0, requestedDeliveryFee);
    const totalAmount = subtotal - discountAmount + deliveryFeeAmount;
    const initialStatus = workerId ? 'processing' : 'pending';
    const normalizedPaymentMethod = String(paymentMethod || 'cash').toLowerCase();
    const normalizedPaymentSubType = normalizedPaymentMethod === 'cash' ? (paymentSubType || 'pay_now') : null;
    const requiresImmediateCashPayment = shouldCreateImmediateCashPayment(normalizedPaymentMethod, normalizedPaymentSubType);
    const resolvedDownPaymentAmount = normalizedPaymentMethod === 'partial' ? Math.max(0, Number(downPaymentAmount || 0)) : 0;
    const normalizedPaymentStatus = normalizedPaymentMethod === 'partial'
      ? (resolvedDownPaymentAmount >= totalAmount ? 'paid' : 'partial')
      : normalizedPaymentMethod === 'cash' && normalizedPaymentSubType === 'pay_on_delivery'
        ? 'unpaid'
        : 'paid';
    const resolvedRemainingBalance = normalizedPaymentMethod === 'partial'
      ? Math.max(0, totalAmount - resolvedDownPaymentAmount)
      : 0;

    if (normalizedPaymentMethod === 'partial') {
      if (!Number.isFinite(resolvedDownPaymentAmount) || resolvedDownPaymentAmount <= 0) {
        return NextResponse.json({ error: 'Partial payment requires a down payment greater than 0.' }, { status: 400 });
      }
      if (resolvedDownPaymentAmount > totalAmount) {
        return NextResponse.json({ error: 'Down payment cannot exceed invoice total.' }, { status: 400 });
      }
    }

    const result = await db.transaction(async (tx) => {
      const [order] = await tx.insert(orders).values({
        orderNumber: generateOrderNumber(),
        customerId,
        status: initialStatus,
        deliveryMethod: deliveryMethod || 'pickup',
        deliveryAddress: deliveryAddress || null,
        notes: notes || null,
        totalAmount: totalAmount.toFixed(2),
        discountAmount: discountAmount.toFixed(2),
        deliveryFee: deliveryFeeAmount.toFixed(2),
        predictedDeliveryDate: predictedDeliveryDate || null,
        paymentMethod: normalizedPaymentMethod,
        paymentSubType: normalizedPaymentSubType,
        paymentStatus: normalizedPaymentStatus,
        downPaymentAmount: resolvedDownPaymentAmount.toFixed(2),
        remainingBalance: resolvedRemainingBalance.toFixed(2),
        createdById: user.id,
      }).returning();

      const items = await tx.insert(orderItems).values(
        normalizedOrderItems.map((item: any) => ({
          orderId: order.id,
          serviceId: item.serviceId,
          itemId: item.itemId,
          quantity: item.quantity,
          unitPrice: item.unitPrice.toString(),
          totalPrice: item.totalPrice.toString(),
          notes: item.notes,
        }))
      ).returning();

      if (workerId) {
        await tx.insert(orderWorkers).values({
          orderId: order.id,
          workerId: Number(workerId),
          assignedById: user.id,
        });
      }

      const invoiceTotalAmount = totalAmount;
      const [invoice] = await tx.insert(invoices).values({
        invoiceNumber: generateInvoiceNumber(),
        orderId: order.id,
        customerId: order.customerId,
        totalAmount: invoiceTotalAmount.toFixed(2),
        paidAmount: '0.00',
        balanceDue: invoiceTotalAmount.toFixed(2),
        paymentStatus: 'unpaid',
        createdById: user.id,
      }).returning();

      const invoiceSourceRows = await tx
        .select({
          orderItem: orderItems,
          service: services,
          item: catalogItems,
        })
        .from(orderItems)
        .leftJoin(services, eq(orderItems.serviceId, services.id))
        .leftJoin(catalogItems, eq(orderItems.itemId, catalogItems.id))
        .where(eq(orderItems.orderId, order.id));

      await tx.insert(invoiceItems).values(
        invoiceSourceRows.map((row) => ({
          invoiceId: invoice.id,
          descriptionEn: `${row.service?.nameEn || 'Service'} - ${row.item?.nameEn || 'Item'}`,
          descriptionAr: `${row.service?.nameAr || 'خدمة'} - ${row.item?.nameAr || 'صنف'}`,
          quantity: row.orderItem.quantity,
          unitPrice: row.orderItem.unitPrice.toString(),
          totalPrice: row.orderItem.totalPrice.toString(),
          orderItemId: row.orderItem.id,
        }))
      );

      let paymentResult: { payment: any; posTransaction: any | null; invoice: any } | null = null;
      if (requiresImmediateCashPayment || (normalizedPaymentMethod === 'partial' && resolvedDownPaymentAmount > 0)) {
        const lockedSession = await lockActiveSession(tx);
        if (!lockedSession) {
          throw new Error('ACTIVE_SESSION_REQUIRED');
        }

        const paymentAmount = requiresImmediateCashPayment
          ? invoiceTotalAmount.toFixed(2)
          : resolvedDownPaymentAmount.toFixed(2);

        paymentResult = await createInvoicePaymentRecord({
          tx,
          invoice,
          user,
          amount: paymentAmount,
          paymentMethod: requiresImmediateCashPayment ? normalizedPaymentMethod : 'cash',
          notes: requiresImmediateCashPayment ? (notes || 'Order cash payment') : `Down payment for order ${order.orderNumber}`,
          idempotencyKey: requiresImmediateCashPayment
            ? `order:${order.id}:invoice:${invoice.id}:pay-now`
            : `order:${order.id}:invoice:${invoice.id}:partial-down-payment`,
          lockedSession,
        });
      }

      await tx.insert(activityLogs).values({
        userId: user.id,
        action: 'create_order',
        entityType: 'order',
        entityId: order.id,
        details: {
          orderNumber: order.orderNumber,
          subtotal,
          discountAmount,
          deliveryFeeAmount,
          totalAmount,
          itemCount: items.length,
          paymentMethod: normalizedPaymentMethod,
          paymentSubType: normalizedPaymentSubType,
          downPaymentAmount: resolvedDownPaymentAmount,
          remainingBalance: resolvedRemainingBalance,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          paymentRecorded: !!paymentResult,
          posTransactionId: paymentResult?.posTransaction?.id ?? null,
        },
      });

      return { order, items, invoice: paymentResult?.invoice ?? invoice, payment: paymentResult?.payment ?? null };
    });

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof OrderItemError) {
      return NextResponse.json({ error: error.messageFor(locale), code: error.code }, { status: 400 });
    }
    if (error instanceof Error && error.message === 'ACTIVE_SESSION_REQUIRED') {
      return NextResponse.json({ error: localizedActiveSessionRequiredError(locale) }, { status: 409 });
    }

    console.error('Create order error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
