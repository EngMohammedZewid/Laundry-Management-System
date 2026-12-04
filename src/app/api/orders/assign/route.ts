import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { orderWorkers, orders, activityLogs } from '@/db/schema';
import { getAuthUser, isManagerOrAbove } from '@/lib/auth';
import { and, eq } from 'drizzle-orm';
import { normalizeAssignmentStage, normalizeWorkerAssignmentIds, isActiveAssignment } from '@/lib/order-workers';

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { orderId, workerIds, workerId, stage, action, assignmentId } = body;
    const targetOrderId = Number(orderId);
    const normalizedStage = normalizeAssignmentStage(stage, 'general');

    if (action === 'complete') {
      if (!targetOrderId || (!assignmentId && !workerId)) {
        return NextResponse.json({ error: 'Assignment ID or worker reference is required' }, { status: 400 });
      }

      const assignmentQuery = assignmentId
        ? db.select().from(orderWorkers).where(and(eq(orderWorkers.id, Number(assignmentId)), eq(orderWorkers.orderId, targetOrderId))).limit(1)
        : db.select().from(orderWorkers).where(and(eq(orderWorkers.orderId, targetOrderId), eq(orderWorkers.workerId, Number(workerId)), eq(orderWorkers.stage, normalizedStage), eq(orderWorkers.status, 'assigned'))).limit(1);

      const [assignment] = await assignmentQuery;
      if (!assignment) {
        return NextResponse.json({ error: 'Assignment not found' }, { status: 404 });
      }

      if (!isManagerOrAbove(user)) {
        return NextResponse.json({ error: 'Only managers and admins can complete worker assignments' }, { status: 403 });
      }

      const [updatedAssignment] = await db
        .update(orderWorkers)
        .set({
          status: 'completed',
          completedAt: new Date(),
        })
        .where(eq(orderWorkers.id, assignment.id))
        .returning();

      await db.insert(activityLogs).values({
        userId: user.id,
        action: 'complete_order_worker_assignment',
        entityType: 'order_worker',
        entityId: updatedAssignment.id,
        details: {
          orderId: targetOrderId,
          workerId: updatedAssignment.workerId,
          stage: updatedAssignment.stage,
        },
      });

      return NextResponse.json({ success: true, assignment: updatedAssignment });
    }

    if (!targetOrderId || !Array.isArray(workerIds) || workerIds.length === 0) {
      return NextResponse.json({ error: 'Order ID and at least one worker ID are required' }, { status: 400 });
    }

    const [order] = await db.select().from(orders).where(eq(orders.id, targetOrderId)).limit(1);

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (order.status === 'delivered' || order.status === 'cancelled') {
      return NextResponse.json({ error: 'Cannot assign workers to a completed or cancelled order' }, { status: 409 });
    }

    const existingAssignments = await db
      .select({ workerId: orderWorkers.workerId, stage: orderWorkers.stage, status: orderWorkers.status })
      .from(orderWorkers)
      .where(eq(orderWorkers.orderId, targetOrderId));

    const stageActiveWorkerIds = existingAssignments
      .filter((row) => isActiveAssignment(row) && normalizeAssignmentStage(row.stage, 'general') === normalizedStage)
      .map((row) => row.workerId);

    const dedupedWorkerIds = normalizeWorkerAssignmentIds(workerIds, stageActiveWorkerIds);
    if (dedupedWorkerIds.length === 0) {
      return NextResponse.json({ success: true, alreadyAssigned: true });
    }

    await db.insert(orderWorkers).values(
      dedupedWorkerIds.map((workerId: number) => ({
        orderId: targetOrderId,
        workerId,
        stage: normalizedStage,
        status: 'assigned' as const,
        assignedById: user.id,
      }))
    );

    await db.update(orders)
      .set({
        status: 'processing',
        updatedAt: new Date(),
      })
      .where(eq(orders.id, targetOrderId));

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'assign_order_workers',
      entityType: 'order',
      entityId: targetOrderId,
      details: { workerIds: dedupedWorkerIds, stage: normalizedStage, orderNumber: order.orderNumber },
    });

    return NextResponse.json({ success: true, stage: normalizedStage, workerIds: dedupedWorkerIds });
  } catch (error) {
    console.error('Assign workers error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
