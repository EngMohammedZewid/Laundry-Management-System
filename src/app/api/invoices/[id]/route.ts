import { NextRequest, NextResponse } from 'next/server';
import { db, ensureOrderColumns } from '@/db';
import { customers, invoiceItems, invoicePayments, invoices, items as itemsTable, orderItems, orders, services, users } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { desc, eq } from 'drizzle-orm';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await ensureOrderColumns();

    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const invoiceId = Number(id);

    const [row] = await db
      .select({
        invoice: invoices,
        customer: customers,
        order: orders,
        createdBy: users,
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(orders, eq(invoices.orderId, orders.id))
      .leftJoin(users, eq(invoices.createdById, users.id))
      .where(eq(invoices.id, invoiceId))
      .limit(1);

    if (!row) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }

    const items = await db
      .select({
        invoiceItem: invoiceItems,
        orderItem: orderItems,
        service: services,
        item: itemsTable,
      })
      .from(invoiceItems)
      .leftJoin(orderItems, eq(invoiceItems.orderItemId, orderItems.id))
      .leftJoin(services, eq(orderItems.serviceId, services.id))
      .leftJoin(itemsTable, eq(orderItems.itemId, itemsTable.id))
      .where(eq(invoiceItems.invoiceId, invoiceId));

    const payments = await db
      .select({
        payment: invoicePayments,
        createdBy: users,
      })
      .from(invoicePayments)
      .leftJoin(users, eq(invoicePayments.createdById, users.id))
      .where(eq(invoicePayments.invoiceId, invoiceId))
      .orderBy(desc(invoicePayments.createdAt));

    return NextResponse.json({
      ...row,
      items,
      payments: payments.map((row) => ({
        ...row.payment,
        createdBy: row.createdBy ? { id: row.createdBy.id, fullName: row.createdBy.fullName, username: row.createdBy.username } : null,
      })),
    });
  } catch (error) {
    console.error('Get invoice error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}