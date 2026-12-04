import { NextRequest, NextResponse } from 'next/server';
import { asc, count, eq, or, sql } from 'drizzle-orm';
import { db, ensureCatalogSchema } from '@/db';
import { activityLogs, itemCategories, items } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { CATEGORY_NAME_MAX, CatalogError, nameKey, validateBilingualNames } from '@/lib/catalog';
import { assertCatalogManager, catalogErrorResponse, isUniqueViolation } from '@/lib/catalog-server';
import { detectRequestLocale } from '@/lib/request-locale';

/** Item categories with how many items each holds. ?active=true for active ones only. */
export async function GET(request: NextRequest) {
  try {
    await ensureCatalogSchema();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const activeOnly = request.nextUrl.searchParams.get('active') === 'true';
    const rows = await db
      .select({
        id: itemCategories.id,
        nameAr: itemCategories.nameAr,
        nameEn: itemCategories.nameEn,
        isActive: itemCategories.isActive,
        itemCount: count(items.id),
      })
      .from(itemCategories)
      .leftJoin(items, eq(items.categoryId, itemCategories.id))
      .where(activeOnly ? eq(itemCategories.isActive, true) : undefined)
      .groupBy(itemCategories.id)
      .orderBy(asc(itemCategories.id));

    return NextResponse.json(rows);
  } catch (error) {
    console.error('Get categories error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const locale = detectRequestLocale(request);

  try {
    await ensureCatalogSchema();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    assertCatalogManager(user);

    const names = validateBilingualNames(await request.json().catch(() => null), CATEGORY_NAME_MAX);
    if (!names.ok) {
      throw new CatalogError(names.error, 400);
    }

    const [existing] = await db
      .select({ id: itemCategories.id, nameAr: itemCategories.nameAr, nameEn: itemCategories.nameEn })
      .from(itemCategories)
      .where(or(
        sql`lower(btrim(${itemCategories.nameAr})) = ${nameKey(names.nameAr)}`,
        sql`lower(btrim(${itemCategories.nameEn})) = ${nameKey(names.nameEn)}`,
      ))
      .limit(1);
    if (existing) {
      throw new CatalogError('DUPLICATE_NAME', 409, { existing });
    }

    const [category] = await db.insert(itemCategories).values({ nameAr: names.nameAr, nameEn: names.nameEn }).returning();

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'create_item_category',
      entityType: 'item_category',
      entityId: category.id,
      details: { nameAr: category.nameAr, nameEn: category.nameEn },
    });

    return NextResponse.json({ ...category, itemCount: 0 });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return catalogErrorResponse(new CatalogError('DUPLICATE_NAME', 409), locale)!;
    }
    const known = catalogErrorResponse(error, locale);
    if (known) return known;
    console.error('Create category error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
