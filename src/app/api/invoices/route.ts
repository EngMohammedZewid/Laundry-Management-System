import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db, ensureOrderColumns } from '@/db';
import { customers, invoiceItems, invoices, items as itemsTable, orderItems, orders, services, users } from '@/db/schema';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { generateInvoiceNumber } from '@/lib/utils';

function computePaymentStatus(totalAmount: number, paidAmount: number) {
  if (paidAmount <= 0) return 'unpaid';
  if (paidAmount >= totalAmount) return 'paid';
  return 'partial';
}

export async function GET(request: NextRequest) {
  try {
    await ensureOrderColumns();

    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const orderId = searchParams.get('orderId');

    let query = db
      .select({
        invoice: invoices,
        customer: customers,
        order: orders,
        createdBy: users,
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(orders, eq(invoices.orderId, orders.id))
      .leftJoin(users, eq(invoices.createdById, users.id));

    if (orderId) {
      query = query.where(eq(invoices.orderId, Number(orderId))) as typeof query;
    }

    const result = await query.orderBy(desc(invoices.createdAt));

    const invoicesWithCounts = await Promise.all(
      result.map(async (row) => {
        const itemRows = await db.select({ id: invoiceItems.id }).from(invoiceItems).where(eq(invoiceItems.invoiceId, row.invoice.id));
        return {
          ...row,
          itemsCount: itemRows.length,
        };
      })
    );

    return NextResponse.json(invoicesWithCounts);
  } catch (error) {
    console.error('Get invoices error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    await ensureOrderColumns();

    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!isAdmin(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json();
    const orderId = Number(body?.orderId);

    if (!Number.isFinite(orderId) || orderId <= 0) {
      return NextResponse.json({ error: 'Valid orderId is required' }, { status: 400 });
    }

    const [existingInvoice] = await db.select().from(invoices).where(eq(invoices.orderId, orderId)).limit(1);
    if (existingInvoice) {
      return NextResponse.json({ error: 'Invoice already exists for this order' }, { status: 409 });
    }

    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const orderItemsRows = await db
      .select({
        orderItem: orderItems,
        service: services,
        item: itemsTable,
      })
      .from(orderItems)
      .leftJoin(services, eq(orderItems.serviceId, services.id))
      .leftJoin(itemsTable, eq(orderItems.itemId, itemsTable.id))
      .where(eq(orderItems.orderId, orderId));

    if (orderItemsRows.length === 0) {
      return NextResponse.json({ error: 'Order has no items to invoice' }, { status: 400 });
    }

    const totalAmount = orderItemsRows.reduce((sum, item) => sum + Number(item.orderItem.totalPrice || 0), 0);
    const paidAmount = 0;
    const balanceDue = totalAmount - paidAmount;

    const createdInvoice = await db.transaction(async (tx) => {
      const [invoice] = await tx
        .insert(invoices)
        .values({
          invoiceNumber: generateInvoiceNumber(),
          orderId: order.id,
          customerId: order.customerId,
          totalAmount: totalAmount.toFixed(2),
          paidAmount: paidAmount.toFixed(2),
          balanceDue: balanceDue.toFixed(2),
          paymentStatus: computePaymentStatus(totalAmount, paidAmount),
          createdById: user.id,
        })
        .returning();

      await tx.insert(invoiceItems).values(
        orderItemsRows.map((item) => ({
          invoiceId: invoice.id,
          descriptionEn: `${item.service?.nameEn || 'Service'} - ${item.item?.nameEn || 'Item'}`,
          descriptionAr: `${item.service?.nameAr || 'خدمة'} - ${item.item?.nameAr || 'صنف'}`,
          quantity: item.orderItem.quantity,
          unitPrice: item.orderItem.unitPrice.toString(),
          totalPrice: item.orderItem.totalPrice.toString(),
          orderItemId: item.orderItem.id,
        }))
      );

      return invoice;
    });

    return NextResponse.json({ invoice: createdInvoice }, { status: 201 });
  } catch (error) {
    console.error('Create invoice error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}