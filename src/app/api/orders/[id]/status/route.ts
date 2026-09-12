import { NextRequest, NextResponse } from 'next/server';
import { db, ensureOrderColumns } from '@/db';
import { orders, activityLogs, invoices } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { and, eq } from 'drizzle-orm';

const allowedTransitions: Record<string, string[]> = {
  pending: ['processing', 'cancelled'],
  processing: ['completed', 'delivered', 'cancelled'],
  completed: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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

    if (nextStatus === 'delivered') {
      const [linkedInvoice] = await db.select().from(invoices).where(eq(invoices.orderId, Number(id))).limit(1);
      if (!linkedInvoice) {
        return NextResponse.json({ error: 'Invoice not found for this order' }, { status: 404 });
      }

      const balanceDue = Number(linkedInvoice.balanceDue || 0);
      if (!Number.isFinite(balanceDue) || balanceDue > 0) {
        return NextResponse.json({ error: 'لا يمكن تسليم الطلب قبل تحصيل المبلغ المتبقي' }, { status: 409 });
      }

      if (order.deliveredAt) {
        return NextResponse.json({ error: 'تم تسليم هذا الطلب مسبقاً' }, { status: 409 });
      }
    }

    const updateData: any = {
      status: nextStatus,
      updatedAt: new Date(),
    };

    if (nextStatus === 'completed') {
      updateData.completedAt = new Date();
    }

    if (nextStatus === 'delivered') {
      updateData.deliveredAt = new Date();
      updateData.deliveredById = user.id;
    }

    const deliveryWhereClause = nextStatus === 'delivered'
      ? and(eq(orders.id, Number(id)), eq(orders.status, currentStatus as any))
      : eq(orders.id, Number(id));

    const [updatedOrder] = await db.update(orders).set(updateData).where(deliveryWhereClause as any).returning();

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
    console.error('Update order status error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
