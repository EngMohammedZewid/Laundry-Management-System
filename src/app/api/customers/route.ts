import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { customers, activityLogs } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { desc, ilike, or } from 'drizzle-orm';
import { CUSTOMER_ERROR_MESSAGES, validateCustomerInput } from '@/lib/customer-validation';
import { escapeLikePattern, findCustomersByPhone, lockPhoneNumber } from '@/lib/customer-store';
import { detectRequestLocale } from '@/lib/request-locale';

/**
 * GET /api/customers
 *   ?phone=   exact mobile-number match (any formatting), used to pick a customer by number
 *   ?search=  partial match on name or phone, used for suggestions and the customers list
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const phone = searchParams.get('phone')?.trim();
    const search = searchParams.get('search')?.trim();

    if (phone) {
      return NextResponse.json(await findCustomersByPhone(db, phone));
    }

    let query = db.select().from(customers);

    if (search) {
      const pattern = `%${escapeLikePattern(search)}%`;
      query = query.where(
        or(
          ilike(customers.name, pattern),
          ilike(customers.phone, pattern)
        )
      ) as any;
    }

    const result = await query.orderBy(desc(customers.createdAt));

    return NextResponse.json(result);
  } catch (error) {
    console.error('Get customers error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const locale = detectRequestLocale(request);

  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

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

      const [existing] = await findCustomersByPhone(tx, input.phone);
      if (existing) {
        return { duplicate: existing };
      }

      const [customer] = await tx.insert(customers).values(input).returning();

      await tx.insert(activityLogs).values({
        userId: user.id,
        action: 'create_customer',
        entityType: 'customer',
        entityId: customer.id,
        details: { name: customer.name, phone: customer.phone },
      });

      return { customer };
    });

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
    console.error('Create customer error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
