import { NextRequest, NextResponse } from 'next/server';
import { and, eq, notExists, sql } from 'drizzle-orm';
import { db, ensureCatalogSchema } from '@/db';
import { activityLogs, items, servicePricing, services } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { CatalogError, validatePrice } from '@/lib/catalog';
import { assertCatalogManager, catalogErrorResponse } from '@/lib/catalog-server';
import { detectRequestLocale } from '@/lib/request-locale';

/**
 * Quick fill: one price for one service across many active items.
 * Body: { serviceId, price, categoryId?: number | null, onlyMissing?: boolean (default true) }
 * - categoryId limits it to one category's items;
 * - onlyMissing fills only pairs with no row yet, so existing prices and pairs marked
 *   "not offered" are left alone; false overwrites them too (and marks them offered).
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
    const parsed = validatePrice(body?.price);
    if (!parsed.ok) throw new CatalogError(parsed.error, 400);

    const serviceId = Number(body?.serviceId);
    if (!Number.isInteger(serviceId) || serviceId <= 0) throw new CatalogError('SERVICE_NOT_FOUND', 400);
    const [service] = await db.select({ id: services.id }).from(services).where(eq(services.id, serviceId)).limit(1);
    if (!service) throw new CatalogError('SERVICE_NOT_FOUND', 404);

    const categoryId = body?.categoryId === null || body?.categoryId === undefined || body?.categoryId === '' ? null : Number(body.categoryId);
    if (categoryId !== null && (!Number.isInteger(categoryId) || categoryId <= 0)) throw new CatalogError('CATEGORY_NOT_FOUND', 400);
    const onlyMissing = body?.onlyMissing !== false;

    const conditions = [eq(items.isActive, true)];
    if (categoryId !== null) conditions.push(eq(items.categoryId, categoryId));
    if (onlyMissing) {
      conditions.push(notExists(
        db.select({ one: sql`1` }).from(servicePricing)
          .where(and(eq(servicePricing.itemId, items.id), eq(servicePricing.serviceId, serviceId)))
      ));
    }

    const targets = await db.select({ id: items.id }).from(items).where(and(...conditions));

    if (targets.length > 0) {
      await db.transaction(async (tx) => {
        await tx
          .insert(servicePricing)
          .values(targets.map((item) => ({ serviceId, itemId: item.id, price: parsed.price, isOffered: true })))
          .onConflictDoUpdate({
            target: [servicePricing.serviceId, servicePricing.itemId],
            set: { price: parsed.price, isOffered: true, updatedAt: sql`now()` },
          });

        await tx.insert(activityLogs).values({
          userId: user.id,
          action: 'bulk_set_pricing',
          entityType: 'pricing',
          entityId: serviceId,
          details: { serviceId, categoryId, onlyMissing, price: parsed.price, itemIds: targets.map((t) => t.id) },
        });
      });
    }

    return NextResponse.json({ updated: targets.length });
  } catch (error) {
    const known = catalogErrorResponse(error, locale);
    if (known) return known;
    console.error('Bulk pricing error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
