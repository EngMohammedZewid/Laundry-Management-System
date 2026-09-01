import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { servicePricing, services, items, activityLogs } from '@/db/schema';
import { getAuthUser, isManagerOrAbove } from '@/lib/auth';
import { eq, and } from 'drizzle-orm';

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const serviceId = searchParams.get('serviceId');
    const itemId = searchParams.get('itemId');

    let query = db
      .select({
        id: servicePricing.id,
        serviceId: servicePricing.serviceId,
        itemId: servicePricing.itemId,
        price: servicePricing.price,
        service: services,
        item: items,
      })
      .from(servicePricing)
      .leftJoin(services, eq(servicePricing.serviceId, services.id))
      .leftJoin(items, eq(servicePricing.itemId, items.id));

    if (serviceId && itemId) {
      query = query.where(
        and(
          eq(servicePricing.serviceId, parseInt(serviceId)),
          eq(servicePricing.itemId, parseInt(itemId))
        )
      ) as any;
    } else if (serviceId) {
      query = query.where(eq(servicePricing.serviceId, parseInt(serviceId))) as any;
    } else if (itemId) {
      query = query.where(eq(servicePricing.itemId, parseInt(itemId))) as any;
    }

    const result = await query;
    return NextResponse.json(result);
  } catch (error) {
    console.error('Get pricing error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user || !isManagerOrAbove(user)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { serviceId, itemId, price } = body;

    if (!serviceId || !itemId || price === undefined) {
      return NextResponse.json({ error: 'Service, item, and price are required' }, { status: 400 });
    }

    // Check if pricing already exists
    const [existing] = await db
      .select()
      .from(servicePricing)
      .where(
        and(
          eq(servicePricing.serviceId, serviceId),
          eq(servicePricing.itemId, itemId)
        )
      )
      .limit(1);

    let result;
    if (existing) {
      // Update existing
      [result] = await db
        .update(servicePricing)
        .set({ price: price.toString(), updatedAt: new Date() })
        .where(eq(servicePricing.id, existing.id))
        .returning();

      await db.insert(activityLogs).values({
        userId: user.id,
        action: 'update_pricing',
        entityType: 'pricing',
        entityId: result.id,
        details: { serviceId, itemId, price },
      });
    } else {
      // Create new
      [result] = await db
        .insert(servicePricing)
        .values({ serviceId, itemId, price: price.toString() })
        .returning();

      await db.insert(activityLogs).values({
        userId: user.id,
        action: 'create_pricing',
        entityType: 'pricing',
        entityId: result.id,
        details: { serviceId, itemId, price },
      });
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error('Create/update pricing error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
