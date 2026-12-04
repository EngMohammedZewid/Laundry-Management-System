import { NextRequest, NextResponse } from 'next/server';
import { db, ensureCatalogSchema } from '@/db';
import { servicePricing, services, items, activityLogs } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { eq, and, sql } from 'drizzle-orm';
import { CatalogError, validatePrice } from '@/lib/catalog';
import { assertCatalogManager, catalogErrorResponse } from '@/lib/catalog-server';
import { detectRequestLocale } from '@/lib/request-locale';

/**
 * The price list. By default only offered pairs, which is what ordering needs;
 * ?all=true also returns pairs marked "not offered" (for the pricing page).
 */
export async function GET(request: NextRequest) {
  try {
    await ensureCatalogSchema();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const includeNotOffered = searchParams.get('all') === 'true';
    const serviceId = Number(searchParams.get('serviceId'));
    const itemId = Number(searchParams.get('itemId'));

    const conditions = [];
    if (!includeNotOffered) conditions.push(eq(servicePricing.isOffered, true));
    if (Number.isInteger(serviceId) && serviceId > 0) conditions.push(eq(servicePricing.serviceId, serviceId));
    if (Number.isInteger(itemId) && itemId > 0) conditions.push(eq(servicePricing.itemId, itemId));

    const result = await db
      .select({
        id: servicePricing.id,
        serviceId: servicePricing.serviceId,
        itemId: servicePricing.itemId,
        price: servicePricing.price,
        isOffered: servicePricing.isOffered,
      })
      .from(servicePricing)
      .where(conditions.length ? and(...conditions) : undefined);

    return NextResponse.json(result);
  } catch (error) {
    console.error('Get pricing error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

async function readPair(body: any) {
  const serviceId = Number(body?.serviceId);
  const itemId = Number(body?.itemId);
  if (!Number.isInteger(serviceId) || serviceId <= 0) throw new CatalogError('SERVICE_NOT_FOUND', 400);
  if (!Number.isInteger(itemId) || itemId <= 0) throw new CatalogError('ITEM_NOT_FOUND', 400);

  const [service] = await db.select({ id: services.id }).from(services).where(eq(services.id, serviceId)).limit(1);
  if (!service) throw new CatalogError('SERVICE_NOT_FOUND', 404);
  const [item] = await db.select({ id: items.id }).from(items).where(eq(items.id, itemId)).limit(1);
  if (!item) throw new CatalogError('ITEM_NOT_FOUND', 404);

  return { serviceId, itemId };
}

/** Set the price of one pair (and mark it offered): { serviceId, itemId, price }. Price must be > 0. */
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
    const { serviceId, itemId } = await readPair(body);

    // One row per pair (unique index), so concurrent saves can't create duplicates.
    const [row] = await db
      .insert(servicePricing)
      .values({ serviceId, itemId, price: parsed.price, isOffered: true })
      .onConflictDoUpdate({
        target: [servicePricing.serviceId, servicePricing.itemId],
        set: { price: parsed.price, isOffered: true, updatedAt: sql`now()` },
      })
      .returning();

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'set_pricing',
      entityType: 'pricing',
      entityId: row.id,
      details: { serviceId, itemId, price: parsed.price },
    });

    return NextResponse.json(row);
  } catch (error) {
    const known = catalogErrorResponse(error, locale);
    if (known) return known;
    console.error('Set pricing error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * Mark one pair as not offered: { serviceId, itemId }. The row is kept (with its last
 * price) so the pricing page can tell "not offered" from "never priced".
 */
export async function DELETE(request: NextRequest) {
  const locale = detectRequestLocale(request);

  try {
    await ensureCatalogSchema();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    assertCatalogManager(user);

    const { serviceId, itemId } = await readPair(await request.json().catch(() => null));

    const [row] = await db
      .insert(servicePricing)
      .values({ serviceId, itemId, price: '0.00', isOffered: false })
      .onConflictDoUpdate({
        target: [servicePricing.serviceId, servicePricing.itemId],
        set: { isOffered: false, updatedAt: sql`now()` },
      })
      .returning();

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'remove_pricing',
      entityType: 'pricing',
      entityId: row.id,
      details: { serviceId, itemId },
    });

    return NextResponse.json(row);
  } catch (error) {
    const known = catalogErrorResponse(error, locale);
    if (known) return known;
    console.error('Remove pricing error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
