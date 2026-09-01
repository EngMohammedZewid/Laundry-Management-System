import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { orders, orderItems, customers, users, services, items as itemsTable, activityLogs, orderWorkers, workers } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { and, desc, eq } from 'drizzle-orm';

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

    const { id } = await params;
    const body = await request.json();
    const { status, deliveryMethod, deliveryAddress, notes } = body;

    const updateData: any = {
      updatedAt: new Date(),
    };

    if (status) updateData.status = status;
    if (deliveryMethod) updateData.deliveryMethod = deliveryMethod;
    if (deliveryAddress !== undefined) updateData.deliveryAddress = deliveryAddress;
    if (notes !== undefined) updateData.notes = notes;

    if (status === 'completed') {
      updateData.completedAt = new Date();
    }

    const [order] = await db
      .update(orders)
      .set(updateData)
      .where(eq(orders.id, parseInt(id)))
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
      details: { orderNumber: order.orderNumber, changes: updateData },
    });

    return NextResponse.json(order);
  } catch (error) {
    console.error('Update order error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
