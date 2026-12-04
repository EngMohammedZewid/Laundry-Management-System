import { NextRequest, NextResponse } from 'next/server';
import { db, ensureCatalogSchema } from '@/db';
import { items, activityLogs, servicePricing } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { asc, eq } from 'drizzle-orm';
import { CatalogError } from '@/lib/catalog';
import { assertCatalogManager, catalogErrorResponse } from '@/lib/catalog-server';
import { assertServicesExist, findDuplicateItem, loadCategory, readItemInput, readItemPrices } from '@/lib/catalog-items';
import { detectRequestLocale } from '@/lib/request-locale';

export async function GET(request: NextRequest) {
  try {
    await ensureCatalogSchema();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const activeOnly = request.nextUrl.searchParams.get('active') === 'true';
    const result = await db
      .select()
      .from(items)
      .where(activeOnly ? eq(items.isActive, true) : undefined)
      .orderBy(asc(items.id));

    return NextResponse.json(result);
  } catch (error) {
    console.error('Get items error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * Create an item, optionally with its prices: { nameAr, nameEn, categoryId, prices: { [serviceId]: price } }.
 * The item and its prices are saved together, so a new item is orderable right away.
 */
export async function POST(request: NextRequest) {
  const locale = detectRequestLocale(request);

  try {
    await ensureCatalogSchema();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    assertCatalogManager(user);

    const body = await request.json().catch(() => null);
    const input = readItemInput(body);
    const prices = readItemPrices(body?.prices);

    const category = await loadCategory(db, input.categoryId);
    const duplicate = await findDuplicateItem(db, input);
    if (duplicate) throw new CatalogError('DUPLICATE_NAME', 409, { existing: duplicate });
    await assertServicesExist(db, prices.map((p) => p.serviceId));

    const item = await db.transaction(async (tx) => {
      const [created] = await tx.insert(items).values({
        nameAr: input.nameAr,
        nameEn: input.nameEn,
        categoryId: category.id,
        categoryAr: category.nameAr,
        categoryEn: category.nameEn,
        isActive: input.isActive,
      }).returning();

      if (prices.length > 0) {
        await tx.insert(servicePricing).values(
          prices.map((p) => ({ serviceId: p.serviceId, itemId: created.id, price: p.price, isOffered: true }))
        );
      }

      await tx.insert(activityLogs).values({
        userId: user.id,
        action: 'create_item',
        entityType: 'item',
        entityId: created.id,
        details: { nameEn: created.nameEn, nameAr: created.nameAr, categoryId: category.id, prices },
      });
      return created;
    });

    return NextResponse.json({ ...item, pricesCreated: prices.length });
  } catch (error) {
    const known = catalogErrorResponse(error, locale);
    if (known) return known;
    console.error('Create item error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
