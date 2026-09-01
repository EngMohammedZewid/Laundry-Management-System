import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { customers, activityLogs } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { desc, ilike, or } from 'drizzle-orm';

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const search = searchParams.get('search');

    let query = db.select().from(customers);

    if (search) {
      query = query.where(
        or(
          ilike(customers.name, `%${search}%`),
          ilike(customers.phone, `%${search}%`)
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
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { name, phone, address, notes } = body;

    if (!name || !phone) {
      return NextResponse.json(
        { error: 'Name and mobile number are required' },
        { status: 400 }
      );
    }

    const [customer] = await db.insert(customers).values({
      name,
      phone: phone || null,
      address: address || null,
      notes: notes || null,
    }).returning();

    // Log activity
    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'create_customer',
      entityType: 'customer',
      entityId: customer.id,
      details: { name: customer.name },
    });

    return NextResponse.json(customer);
  } catch (error) {
    console.error('Create customer error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
