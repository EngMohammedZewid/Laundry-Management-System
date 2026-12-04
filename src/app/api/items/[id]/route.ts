import { NextRequest, NextResponse } from 'next/server';
import { db, ensureCatalogSchema } from '@/db';
import { items, activityLogs } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { eq, sql } from 'drizzle-orm';
import { CatalogError } from '@/lib/catalog';
import { assertCatalogManager, catalogErrorResponse, parseId } from '@/lib/catalog-server';
import { findDuplicateItem, loadCategory, readItemInput } from '@/lib/catalog-items';
import { detectRequestLocale } from '@/lib/request-locale';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const locale = detectRequestLocale(request);

  try {
    await ensureCatalogSchema();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const id = parseId((await params).id);
    const [item] = id ? await db.select().from(items).where(eq(items.id, id)).limit(1) : [];
    if (!item) throw new CatalogError('ITEM_NOT_FOUND', 404);

    return NextResponse.json(item);
  } catch (error) {
    const known = catalogErrorResponse(error, locale);
    if (known) return known;
    console.error('Get item error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * Edit an item or turn it on/off: { nameAr, nameEn, categoryId, isActive }. Prices are
 * edited on the pricing page. Items are never deleted (orders point at them); there is
 * no DELETE handler, so a delete request gets 405.
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const locale = detectRequestLocale(request);

  try {
    await ensureCatalogSchema();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    assertCatalogManager(user);

    const id = parseId((await params).id);
    if (!id) throw new CatalogError('ITEM_NOT_FOUND', 404);

    const input = readItemInput(await request.json().catch(() => null));
    const category = await loadCategory(db, input.categoryId);
    const duplicate = await findDuplicateItem(db, input, id);
    if (duplicate) throw new CatalogError('DUPLICATE_NAME', 409, { existing: duplicate });

    const [item] = await db
      .update(items)
      .set({
        nameAr: input.nameAr,
        nameEn: input.nameEn,
        categoryId: category.id,
        categoryAr: category.nameAr,
        categoryEn: category.nameEn,
        isActive: input.isActive,
        updatedAt: sql`now()`,
      })
      .where(eq(items.id, id))
      .returning();
    if (!item) throw new CatalogError('ITEM_NOT_FOUND', 404);

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'update_item',
      entityType: 'item',
      entityId: item.id,
      details: { nameEn: item.nameEn, nameAr: item.nameAr, categoryId: category.id, isActive: item.isActive },
    });

    return NextResponse.json(item);
  } catch (error) {
    const known = catalogErrorResponse(error, locale);
    if (known) return known;
    console.error('Update item error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
