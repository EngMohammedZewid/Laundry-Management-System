import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { activityLogs, invoiceItems, invoicePayments, invoices } from '@/db/schema';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { eq } from 'drizzle-orm';

function computePaymentStatus(totalAmount: number, paidAmount: number) {
  if (paidAmount <= 0) return 'unpaid';
  if (paidAmount >= totalAmount) return 'paid';
  return 'partial';
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!isAdmin(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id, itemId } = await params;
    const invoiceId = Number(id);
    const invoiceItemId = Number(itemId);

    const body = await request.json();
    const unitPriceValue = Number(body?.unitPrice);
    const quantityValue = Number(body?.quantity);

    if (!Number.isFinite(unitPriceValue) || unitPriceValue < 0) {
      return NextResponse.json({ error: 'Unit price must be a valid non-negative number' }, { status: 400 });
    }

    if (!Number.isFinite(quantityValue) || quantityValue <= 0 || !Number.isInteger(quantityValue)) {
      return NextResponse.json({ error: 'Quantity must be a valid integer greater than 0' }, { status: 400 });
    }

    const [invoice] = await db.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
    if (!invoice) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }

    const [existingItem] = await db
      .select()
      .from(invoiceItems)
      .where(eq(invoiceItems.id, invoiceItemId))
      .limit(1);

    if (!existingItem || existingItem.invoiceId !== invoiceId) {
      return NextResponse.json({ error: 'Invoice item not found' }, { status: 404 });
    }

    const updatedItemTotal = unitPriceValue * quantityValue;

    const result = await db.transaction(async (tx) => {
      const [updatedItem] = await tx
        .update(invoiceItems)
        .set({
          unitPrice: unitPriceValue.toFixed(2),
          quantity: quantityValue,
          totalPrice: updatedItemTotal.toFixed(2),
        })
        .where(eq(invoiceItems.id, invoiceItemId))
        .returning();

      const updatedItems = await tx.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, invoiceId));
      const updatedPayments = await tx.select().from(invoicePayments).where(eq(invoicePayments.invoiceId, invoiceId));

      const recalculatedTotalAmount = updatedItems.reduce((sum, item) => sum + Number(item.totalPrice || 0), 0);
      const recalculatedPaidAmount = updatedPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
      const recalculatedBalanceDue = Math.max(0, recalculatedTotalAmount - recalculatedPaidAmount);

      const [updatedInvoice] = await tx
        .update(invoices)
        .set({
          totalAmount: recalculatedTotalAmount.toFixed(2),
          paidAmount: recalculatedPaidAmount.toFixed(2),
          balanceDue: recalculatedBalanceDue.toFixed(2),
          paymentStatus: computePaymentStatus(recalculatedTotalAmount, recalculatedPaidAmount),
          updatedAt: new Date(),
        })
        .where(eq(invoices.id, invoiceId))
        .returning();

      await tx.insert(activityLogs).values({
        userId: user.id,
        action: 'update_invoice_item',
        entityType: 'invoice_item',
        entityId: updatedItem.id,
        details: {
          invoiceId,
          invoiceNumber: invoice.invoiceNumber,
          previousUnitPrice: existingItem.unitPrice,
          previousQuantity: existingItem.quantity,
          newUnitPrice: unitPriceValue,
          newQuantity: quantityValue,
          newTotalPrice: updatedItemTotal,
        },
      });

      return { updatedItem, updatedInvoice };
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error('Update invoice item error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}