import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { customers, activityLogs, orders } from '@/db/schema';
import { getAuthUser, isManagerOrAbove } from '@/lib/auth';
import { count, eq } from 'drizzle-orm';
import { CUSTOMER_ERROR_MESSAGES, validateCustomerInput } from '@/lib/customer-validation';
import { findCustomersByPhone, lockPhoneNumber } from '@/lib/customer-store';
import { detectRequestLocale } from '@/lib/request-locale';

function parseCustomerId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function notFound(locale: 'ar' | 'en') {
  return NextResponse.json({ error: CUSTOMER_ERROR_MESSAGES.NOT_FOUND[locale], code: 'NOT_FOUND' }, { status: 404 });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const locale = detectRequestLocale(request);

  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const id = parseCustomerId((await params).id);
    if (!id) return notFound(locale);

    const [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.id, id))
      .limit(1);

    if (!customer) return notFound(locale);

    return NextResponse.json(customer);
  } catch (error) {
    console.error('Get customer error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const locale = detectRequestLocale(request);

  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const id = parseCustomerId((await params).id);
    if (!id) return notFound(locale);

    // Same rules as creating: the phone can't be cleared or changed to an invalid number.
    const validation = validateCustomerInput(await request.json().catch(() => null));
    if (!validation.ok) {
      return NextResponse.json(
        { error: CUSTOMER_ERROR_MESSAGES[validation.error][locale], code: validation.error },
        { status: 400 }
      );
    }
    const input = validation.value;

    const result = await db.transaction(async (tx) => {
      await lockPhoneNumber(tx, input.phone);

      const [duplicate] = await findCustomersByPhone(tx, input.phone, id);
      if (duplicate) {
        return { duplicate };
      }

      const [customer] = await tx
        .update(customers)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(customers.id, id))
        .returning();

      if (!customer) {
        return { notFound: true as const };
      }

      await tx.insert(activityLogs).values({
        userId: user.id,
        action: 'update_customer',
        entityType: 'customer',
        entityId: customer.id,
        details: { name: customer.name, phone: customer.phone },
      });

      return { customer };
    });

    if ('notFound' in result) return notFound(locale);
    if ('duplicate' in result) {
      return NextResponse.json(
        {
          error: `${CUSTOMER_ERROR_MESSAGES.DUPLICATE_PHONE[locale]}: ${result.duplicate.name}`,
          code: 'DUPLICATE_PHONE',
          existingCustomer: result.duplicate,
        },
        { status: 409 }
      );
    }

    return NextResponse.json(result.customer);
  } catch (error) {
    console.error('Update customer error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const locale = detectRequestLocale(request);

  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!isManagerOrAbove(user)) {
      return NextResponse.json({ error: CUSTOMER_ERROR_MESSAGES.FORBIDDEN[locale], code: 'FORBIDDEN' }, { status: 403 });
    }

    const id = parseCustomerId((await params).id);
    if (!id) return notFound(locale);

    // Orders (and their invoices) point at the customer, so the database refuses the delete.
    // Check first to return a clear message instead of a constraint error.
    const [{ value: orderCount }] = await db.select({ value: count() }).from(orders).where(eq(orders.customerId, id));
    if (orderCount > 0) {
      return NextResponse.json(
        { error: `${CUSTOMER_ERROR_MESSAGES.HAS_ORDERS[locale]} (${orderCount})`, code: 'HAS_ORDERS', orderCount },
        { status: 409 }
      );
    }

    const [customer] = await db
      .delete(customers)
      .where(eq(customers.id, id))
      .returning();

    if (!customer) return notFound(locale);

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'delete_customer',
      entityType: 'customer',
      entityId: customer.id,
      details: { name: customer.name, phone: customer.phone },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    // A reference added between the check and the delete (e.g. a new order) lands here.
    if ((error as { cause?: { code?: string }; code?: string })?.cause?.code === '23503' || (error as { code?: string })?.code === '23503') {
      return NextResponse.json({ error: CUSTOMER_ERROR_MESSAGES.HAS_ORDERS[locale], code: 'HAS_ORDERS' }, { status: 409 });
    }
    console.error('Delete customer error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
