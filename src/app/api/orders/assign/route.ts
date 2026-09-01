import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { orderWorkers, orders, activityLogs } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { eq } from 'drizzle-orm';
import { normalizeWorkerAssignmentIds } from '@/lib/order-workers';

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { orderId, workerIds } = body;

    if (!orderId || !Array.isArray(workerIds) || workerIds.length === 0) {
      return NextResponse.json({ error: 'Order ID and at least one worker ID are required' }, { status: 400 });
    }

    const [order] = await db.select().from(orders).where(eq(orders.id, Number(orderId))).limit(1);

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const existingAssignments = await db
      .select({ workerId: orderWorkers.workerId })
      .from(orderWorkers)
      .where(eq(orderWorkers.orderId, Number(orderId)));

    const dedupedWorkerIds = normalizeWorkerAssignmentIds(workerIds, existingAssignments.map((row) => row.workerId));
    if (dedupedWorkerIds.length === 0) {
      return NextResponse.json({ success: true, alreadyAssigned: true });
    }

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (order.status === 'delivered' || order.status === 'cancelled') {
      return NextResponse.json({ error: 'Cannot assign workers to a completed or cancelled order' }, { status: 409 });
    }

    await db.insert(orderWorkers).values(
      dedupedWorkerIds.map((workerId: number) => ({
        orderId: Number(orderId),
        workerId,
        assignedById: user.id,
      }))
    );

    await db.update(orders)
      .set({
        status: 'processing',
        updatedAt: new Date(),
      })
      .where(eq(orders.id, Number(orderId)));

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'assign_order_workers',
      entityType: 'order',
      entityId: Number(orderId),
      details: { workerIds: dedupedWorkerIds, orderNumber: order.orderNumber },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Assign workers error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
