import { NextRequest, NextResponse } from 'next/server';
import { db, ensureOrderColumns } from '@/db';
import { orders, activityLogs } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { eq } from 'drizzle-orm';
import { DeliveryError, deliverOrder } from '@/lib/order-delivery';
import { detectRequestLocale } from '@/lib/request-locale';

// "delivered" is only reachable from "completed" (ready), through deliverOrder().
const allowedTransitions: Record<string, string[]> = {
  pending: ['processing', 'cancelled'],
  processing: ['completed', 'cancelled'],
  completed: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const locale = detectRequestLocale(request);

  try {
    await ensureOrderColumns();

    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json();
    const nextStatus = body?.status;

    if (!nextStatus) {
      return NextResponse.json({ error: 'Status is required' }, { status: 400 });
    }

    const [order] = await db.select().from(orders).where(eq(orders.id, Number(id))).limit(1);

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const currentStatus = String(order.status);

    if (nextStatus === currentStatus) {
      if (nextStatus === 'delivered') {
        return NextResponse.json({ error: 'تم تسليم هذا الطلب مسبقاً' }, { status: 409 });
      }
      return NextResponse.json(order);
    }

    const allowedNext = allowedTransitions[currentStatus] || [];

    if (!allowedNext.includes(nextStatus)) {
      return NextResponse.json({ error: `Invalid status transition from ${currentStatus} to ${nextStatus}` }, { status: 400 });
    }

    // Workers move orders through the work (processing, ready); cancelling an order is a
    // front-desk decision.
    if (nextStatus === 'cancelled' && !['admin', 'manager', 'cashier'].includes(user.role)) {
      return NextResponse.json(
        { error: locale === 'ar' ? 'إلغاء الطلب للمدير أو الكاشير بس.' : 'Only a manager or cashier can cancel an order.' },
        { status: 403 }
      );
    }

    if (nextStatus === 'delivered') {
      // Same rules as the delivery screen: role check, invoice fully paid, row locks.
      const result = await db.transaction((tx) => deliverOrder(tx, { orderId: Number(id), user, input: {} }));
      return NextResponse.json(result.order);
    }

    const updateData: any = {
      status: nextStatus,
      updatedAt: new Date(),
    };

    if (nextStatus === 'completed') {
      updateData.completedAt = new Date();
    }

    const [updatedOrder] = await db.update(orders).set(updateData).where(eq(orders.id, Number(id))).returning();

    if (!updatedOrder) {
      return NextResponse.json({ error: 'Order status changed, refresh and retry.' }, { status: 409 });
    }

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'update_order_status',
      entityType: 'order',
      entityId: Number(id),
      details: { from: currentStatus, to: nextStatus, orderNumber: order.orderNumber },
    });

    return NextResponse.json(updatedOrder);
  } catch (error) {
    if (error instanceof DeliveryError) {
      return NextResponse.json({ error: error.messageFor(locale), code: error.code }, { status: error.status });
    }
    console.error('Update order status error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
