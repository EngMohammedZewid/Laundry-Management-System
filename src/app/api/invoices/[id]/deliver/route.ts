import { NextRequest, NextResponse } from 'next/server';
import { and, eq, sql } from 'drizzle-orm';
import { db, ensureOrderColumns } from '@/db';
import { activityLogs, invoices, orders } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { canUsePos } from '@/lib/pos';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await ensureOrderColumns();

    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!canUsePos(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await params;
    const invoiceId = Number(id);

    if (!Number.isFinite(invoiceId) || invoiceId <= 0) {
      return NextResponse.json({ error: 'Valid invoice id is required' }, { status: 400 });
    }

    const result = await db.transaction(async (tx) => {
      const invoiceLockResult = await tx.execute(sql`
        SELECT *
        FROM invoices
        WHERE id = ${invoiceId}
        LIMIT 1
        FOR UPDATE
      `);

      const invoice = (invoiceLockResult.rows?.[0] as any) || null;
      if (!invoice) {
        throw new Error('INVOICE_NOT_FOUND');
      }

      const orderLockResult = await tx.execute(sql`
        SELECT *
        FROM orders
        WHERE id = ${invoice.order_id}
        LIMIT 1
        FOR UPDATE
      `);

      const order = (orderLockResult.rows?.[0] as any) || null;
      if (!order) {
        throw new Error('ORDER_NOT_FOUND');
      }

      if (String(order.status) === 'delivered' || order.delivered_at) {
        throw new Error('ORDER_ALREADY_DELIVERED');
      }

      if (String(order.status) !== 'completed') {
        throw new Error('ORDER_NOT_READY_FOR_DELIVERY');
      }

      const balanceDue = Number(invoice.balance_due || 0);
      if (!Number.isFinite(balanceDue)) {
        throw new Error('INVALID_INVOICE_BALANCE');
      }

      if (balanceDue > 0) {
        throw new Error('OUTSTANDING_BALANCE');
      }

      const [updatedOrder] = await tx
        .update(orders)
        .set({
          status: 'delivered',
          deliveredAt: new Date(),
          deliveredById: user.id,
          updatedAt: new Date(),
        })
        .where(and(eq(orders.id, Number(order.id)), eq(orders.status, 'completed')))
        .returning();

      if (!updatedOrder) {
        throw new Error('DELIVERY_RACE_CONDITION');
      }

      await tx.insert(activityLogs).values({
        userId: user.id,
        action: 'deliver_order',
        entityType: 'order',
        entityId: updatedOrder.id,
        details: {
          orderNumber: updatedOrder.orderNumber,
          invoiceId: Number(invoice.id),
          invoiceNumber: String(invoice.invoice_number || ''),
          deliveredBy: {
            id: user.id,
            username: user.username,
            fullName: user.fullName,
          },
          deliveredAt: updatedOrder.deliveredAt,
        },
      });

      return { order: updatedOrder };
    });

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Error && error.message === 'INVOICE_NOT_FOUND') {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }

    if (error instanceof Error && error.message === 'ORDER_NOT_FOUND') {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (error instanceof Error && error.message === 'ORDER_NOT_READY_FOR_DELIVERY') {
      return NextResponse.json({ error: 'لا يمكن تسليم الطلب إلا بعد اكتمال التجهيز' }, { status: 400 });
    }

    if (error instanceof Error && error.message === 'ORDER_ALREADY_DELIVERED') {
      return NextResponse.json({ error: 'تم تسليم هذا الطلب مسبقاً' }, { status: 409 });
    }

    if (error instanceof Error && error.message === 'OUTSTANDING_BALANCE') {
      return NextResponse.json({ error: 'لا يمكن تسليم الطلب قبل تحصيل المبلغ المتبقي' }, { status: 409 });
    }

    if (error instanceof Error && error.message === 'INVALID_INVOICE_BALANCE') {
      return NextResponse.json({ error: 'Invalid invoice balance state' }, { status: 400 });
    }

    if (error instanceof Error && error.message === 'DELIVERY_RACE_CONDITION') {
      return NextResponse.json({ error: 'Order delivery status changed, refresh and retry.' }, { status: 409 });
    }

    console.error('Deliver order from invoice error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
