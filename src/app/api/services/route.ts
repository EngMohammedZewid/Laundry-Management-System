import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { services, activityLogs } from '@/db/schema';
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

    let query = db.select().from(services);
    if (activeOnly) {
      query = query.where(eq(services.isActive, true)) as any;
    }

    const result = await query.orderBy(desc(services.createdAt));
    return NextResponse.json(result);
  } catch (error) {
    console.error('Get services error:', error);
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
    const { nameEn, nameAr, descriptionEn, descriptionAr, isActive } = body;

    if (!nameEn || !nameAr) {
      return NextResponse.json({ error: 'Name in both languages is required' }, { status: 400 });
    }

    const [service] = await db.insert(services).values({
      nameEn,
      nameAr,
      descriptionEn: descriptionEn || null,
      descriptionAr: descriptionAr || null,
      isActive: isActive ?? true,
    }).returning();

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'create_service',
      entityType: 'service',
      entityId: service.id,
      details: { nameEn, nameAr },
    });

    return NextResponse.json(service);
  } catch (error) {
    console.error('Create service error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
