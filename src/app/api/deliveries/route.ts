import { NextRequest, NextResponse } from 'next/server';
import { and, asc, count, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { db, ensureOrderColumns } from '@/db';
import { customers, invoices, orderItems, orders } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { canDeliverOrders } from '@/lib/order-delivery';

/**
 * Orders that are ready to hand over (status "completed"), oldest expected date first.
 * ?search= matches order number, customer name or phone.
 */
export async function GET(request: NextRequest) {
  try {
    await ensureOrderColumns();

    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!canDeliverOrders(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const search = request.nextUrl.searchParams.get('search')?.trim();
    const conditions = [eq(orders.status, 'completed')];
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(or(
        ilike(orders.orderNumber, pattern),
        ilike(customers.name, pattern),
        ilike(customers.phone, pattern),
      )!);
    }

    const rows = await db
      .select({
        order: {
          id: orders.id,
          orderNumber: orders.orderNumber,
          deliveryMethod: orders.deliveryMethod,
          deliveryAddress: orders.deliveryAddress,
          predictedDeliveryDate: orders.predictedDeliveryDate,
          totalAmount: orders.totalAmount,
          completedAt: orders.completedAt,
          createdAt: orders.createdAt,
          notes: orders.notes,
        },
        customer: {
          id: customers.id,
          name: customers.name,
          phone: customers.phone,
        },
        invoice: {
          id: invoices.id,
          invoiceNumber: invoices.invoiceNumber,
          totalAmount: invoices.totalAmount,
          paidAmount: invoices.paidAmount,
          balanceDue: invoices.balanceDue,
        },
      })
      .from(orders)
      .leftJoin(customers, eq(orders.customerId, customers.id))
      .leftJoin(invoices, eq(invoices.orderId, orders.id))
      .where(and(...conditions))
      // Orders with an expected date come first, earliest (most overdue) at the top.
      .orderBy(sql`${orders.predictedDeliveryDate} ASC NULLS LAST`, asc(orders.completedAt));

    const orderIds = rows.map((row) => row.order.id);
    const pieceCounts = orderIds.length
      ? await db
          .select({ orderId: orderItems.orderId, pieces: sql<number>`COALESCE(SUM(${orderItems.quantity}), 0)::int`, lines: count() })
          .from(orderItems)
          .where(inArray(orderItems.orderId, orderIds))
          .groupBy(orderItems.orderId)
      : [];
    const piecesByOrder = new Map(pieceCounts.map((entry) => [entry.orderId, entry]));

    return NextResponse.json(rows.map((row) => ({
      ...row,
      pieces: piecesByOrder.get(row.order.id)?.pieces ?? 0,
      lines: piecesByOrder.get(row.order.id)?.lines ?? 0,
    })));
  } catch (error) {
    console.error('Get deliveries error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
