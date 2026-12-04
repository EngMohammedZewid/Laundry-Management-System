import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { orders, orderItems, customers, users, services, items as itemsTable, activityLogs, orderWorkers, workers } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { and, desc, eq, sql } from 'drizzle-orm';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const orderId = parseInt(id);

    const [order] = await db
      .select({
        order: orders,
        customer: customers,
        createdBy: users,
      })
      .from(orders)
      .leftJoin(customers, eq(orders.customerId, customers.id))
      .leftJoin(users, eq(orders.createdById, users.id))
      .where(eq(orders.id, orderId))
      .limit(1);

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const orderItemsList = await db
      .select({
        orderItem: orderItems,
        service: services,
        item: itemsTable,
      })
      .from(orderItems)
      .leftJoin(services, eq(orderItems.serviceId, services.id))
      .leftJoin(itemsTable, eq(orderItems.itemId, itemsTable.id))
      .where(eq(orderItems.orderId, orderId));

    const assignments = await db
      .select({
        assignment: orderWorkers,
        worker: workers,
      })
      .from(orderWorkers)
      .leftJoin(workers, eq(orderWorkers.workerId, workers.id))
      .where(eq(orderWorkers.orderId, orderId))
      .orderBy(desc(orderWorkers.assignedAt));

    const activeAssignments = assignments.filter((assignment) => assignment.assignment.status === 'assigned');
    const uniqueWorkers = new Map<number, any>();
    activeAssignments.forEach((assignment) => {
      const worker = assignment.worker;
      if (worker && worker.id && !uniqueWorkers.has(worker.id)) {
        uniqueWorkers.set(worker.id, worker);
      }
    });

    return NextResponse.json({
      ...order,
      items: orderItemsList,
      assignedWorkers: Array.from(uniqueWorkers.values()),
      assignments: assignments.map((entry) => ({
        ...entry.assignment,
        worker: entry.worker,
      })),
    });
  } catch (error) {
    console.error('Get order error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const orderId = Number((await params).id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }
    const body = await request.json().catch(() => null);

    // Status is not editable here: it changes only through /api/orders/[id]/status and the
    // delivery routes, which enforce the allowed transitions, roles and payment rules.
    // Accepting it here let any signed-in user mark an unpaid order as delivered.
    if (body && 'status' in body) {
      return NextResponse.json(
        { error: 'Use /api/orders/[id]/status to change an order status.' },
        { status: 400 }
      );
    }

    const updateData: Record<string, unknown> = {
      updatedAt: sql`now()`,
    };

    if (body?.deliveryMethod !== undefined) {
      if (body.deliveryMethod !== 'pickup' && body.deliveryMethod !== 'delivery') {
        return NextResponse.json({ error: 'Invalid delivery method' }, { status: 400 });
      }
      updateData.deliveryMethod = body.deliveryMethod;
    }
    if (body?.deliveryAddress !== undefined) {
      updateData.deliveryAddress = typeof body.deliveryAddress === 'string' ? body.deliveryAddress.trim().slice(0, 1000) || null : null;
    }
    if (body?.notes !== undefined) {
      updateData.notes = typeof body.notes === 'string' ? body.notes.slice(0, 2000) || null : null;
    }

    const [order] = await db
      .update(orders)
      .set(updateData)
      .where(eq(orders.id, orderId))
      .returning();

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // Log activity
    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'update_order',
      entityType: 'order',
      entityId: order.id,
      details: { orderNumber: order.orderNumber, changes: { ...updateData, updatedAt: undefined } },
    });

    return NextResponse.json(order);
  } catch (error) {
    console.error('Update order error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
