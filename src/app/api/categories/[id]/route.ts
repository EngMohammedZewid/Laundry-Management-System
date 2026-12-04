import { NextRequest, NextResponse } from 'next/server';
import { and, eq, ne, or, sql } from 'drizzle-orm';
import { db, ensureCatalogSchema } from '@/db';
import { activityLogs, itemCategories, items } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { CATEGORY_NAME_MAX, CatalogError, nameKey, validateBilingualNames } from '@/lib/catalog';
import { assertCatalogManager, catalogErrorResponse, isUniqueViolation, parseId } from '@/lib/catalog-server';
import { detectRequestLocale } from '@/lib/request-locale';

/**
 * Rename a category or turn it on/off. Body: { nameAr, nameEn, isActive }.
 * Renaming updates the name copies stored on its items. Categories are never deleted.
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
    if (!id) throw new CatalogError('CATEGORY_NOT_FOUND', 404);

    const body = await request.json().catch(() => null);
    const names = validateBilingualNames(body, CATEGORY_NAME_MAX);
    if (!names.ok) throw new CatalogError(names.error, 400);

    const [duplicate] = await db
      .select({ id: itemCategories.id, nameAr: itemCategories.nameAr, nameEn: itemCategories.nameEn })
      .from(itemCategories)
      .where(and(
        ne(itemCategories.id, id),
        or(
          sql`lower(btrim(${itemCategories.nameAr})) = ${nameKey(names.nameAr)}`,
          sql`lower(btrim(${itemCategories.nameEn})) = ${nameKey(names.nameEn)}`,
        ),
      ))
      .limit(1);
    if (duplicate) throw new CatalogError('DUPLICATE_NAME', 409, { existing: duplicate });

    const category = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(itemCategories)
        .set({
          nameAr: names.nameAr,
          nameEn: names.nameEn,
          isActive: typeof body?.isActive === 'boolean' ? body.isActive : true,
          updatedAt: sql`now()`,
        })
        .where(eq(itemCategories.id, id))
        .returning();
      if (!updated) throw new CatalogError('CATEGORY_NOT_FOUND', 404);

      await tx
        .update(items)
        .set({ categoryAr: updated.nameAr, categoryEn: updated.nameEn })
        .where(eq(items.categoryId, id));

      await tx.insert(activityLogs).values({
        userId: user.id,
        action: 'update_item_category',
        entityType: 'item_category',
        entityId: id,
        details: { nameAr: updated.nameAr, nameEn: updated.nameEn, isActive: updated.isActive },
      });
      return updated;
    });

    return NextResponse.json(category);
  } catch (error) {
    if (isUniqueViolation(error)) {
      return catalogErrorResponse(new CatalogError('DUPLICATE_NAME', 409), locale)!;
    }
    const known = catalogErrorResponse(error, locale);
    if (known) return known;
    console.error('Update category error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
