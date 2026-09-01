import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { items, activityLogs } from '@/db/schema';
import { getAuthUser, isManagerOrAbove } from '@/lib/auth';
import { eq } from 'drizzle-orm';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const [item] = await db.select().from(items).where(eq(items.id, Number(id))).limit(1);

    if (!item) {
      return NextResponse.json({ error: 'Item not found' }, { status: 404 });
    }

    return NextResponse.json(item);
  } catch (error) {
    console.error('Get item error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser();
    if (!user || !isManagerOrAbove(user)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json();
    const { nameEn, nameAr, categoryEn, categoryAr, isActive } = body;

    if (!nameEn || !nameAr) {
      return NextResponse.json({ error: 'Name in both languages is required' }, { status: 400 });
    }

    const [item] = await db
      .update(items)
      .set({
        nameEn,
        nameAr,
        categoryEn: categoryEn || null,
        categoryAr: categoryAr || null,
        isActive: isActive ?? true,
        updatedAt: new Date(),
      })
      .where(eq(items.id, Number(id)))
      .returning();

    if (!item) {
      return NextResponse.json({ error: 'Item not found' }, { status: 404 });
    }

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'update_item',
      entityType: 'item',
      entityId: item.id,
      details: { nameEn: item.nameEn, nameAr: item.nameAr },
    });

    return NextResponse.json(item);
  } catch (error) {
    console.error('Update item error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser();
    if (!user || !isManagerOrAbove(user)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const [item] = await db.delete(items).where(eq(items.id, Number(id))).returning();

    if (!item) {
      return NextResponse.json({ error: 'Item not found' }, { status: 404 });
    }

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'delete_item',
      entityType: 'item',
      entityId: item.id,
      details: { nameEn: item.nameEn, nameAr: item.nameAr },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Delete item error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}