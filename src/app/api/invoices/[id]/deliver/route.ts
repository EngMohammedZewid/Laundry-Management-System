import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, ensureOrderColumns } from '@/db';
import { invoices } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { DeliveryError, canDeliverOrders, deliverOrder, parseDeliveryInput } from '@/lib/order-delivery';
import { detectRequestLocale } from '@/lib/request-locale';

// Deliver the order behind an invoice. Same rules as /api/orders/[id]/deliver.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const locale = detectRequestLocale(request);

  try {
    await ensureOrderColumns();

    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!canDeliverOrders(user)) {
      throw new DeliveryError('FORBIDDEN');
    }

    const { id } = await params;
    const invoiceId = Number(id);
    if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
      return NextResponse.json({ error: 'Valid invoice id is required' }, { status: 400 });
    }

    const input = parseDeliveryInput(await request.json().catch(() => null));

    const [invoice] = await db.select({ orderId: invoices.orderId }).from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
    if (!invoice) {
      throw new DeliveryError('INVOICE_NOT_FOUND');
    }

    const result = await db.transaction((tx) => deliverOrder(tx, { orderId: invoice.orderId, user, input }));
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof DeliveryError) {
      return NextResponse.json({ error: error.messageFor(locale), code: error.code }, { status: error.status });
    }
    console.error('Deliver order from invoice error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
