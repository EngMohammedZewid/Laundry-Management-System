import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { items, activityLogs } from '@/db/schema';
import { getAuthUser, isManagerOrAbove } from '@/lib/auth';
import { desc, eq } from 'drizzle-orm';

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const activeOnly = searchParams.get('active') === 'true';

    let query = db.select().from(items);
    if (activeOnly) {
      query = query.where(eq(items.isActive, true)) as any;
    }

    const result = await query.orderBy(desc(items.createdAt));
    return NextResponse.json(result);
  } catch (error) {
    console.error('Get items error:', error);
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
    const { nameEn, nameAr, categoryEn, categoryAr, isActive } = body;

    if (!nameEn || !nameAr) {
      return NextResponse.json({ error: 'Name in both languages is required' }, { status: 400 });
    }

    const [item] = await db.insert(items).values({
      nameEn,
      nameAr,
      categoryEn: categoryEn || null,
      categoryAr: categoryAr || null,
      isActive: isActive ?? true,
    }).returning();

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'create_item',
      entityType: 'item',
      entityId: item.id,
      details: { nameEn, nameAr },
    });

    return NextResponse.json(item);
  } catch (error) {
    console.error('Create item error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
