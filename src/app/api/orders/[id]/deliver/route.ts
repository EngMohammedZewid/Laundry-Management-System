import { NextRequest, NextResponse } from 'next/server';
import { db, ensureOrderColumns } from '@/db';
import { getAuthUser } from '@/lib/auth';
import { DeliveryError, canDeliverOrders, deliverOrder, parseDeliveryInput } from '@/lib/order-delivery';
import { detectRequestLocale } from '@/lib/request-locale';

/**
 * Hand an order over to the customer.
 * Body (all optional): { receivedByName, deliveryNotes, payment: { method, idempotencyKey } }.
 * When `payment` is given, the full remaining balance is collected in the same transaction.
 */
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
    const orderId = Number(id);
    const input = parseDeliveryInput(await request.json().catch(() => null));

    const result = await db.transaction((tx) => deliverOrder(tx, { orderId, user, input }));
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof DeliveryError) {
      return NextResponse.json({ error: error.messageFor(locale), code: error.code }, { status: error.status });
    }
    console.error('Deliver order error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
