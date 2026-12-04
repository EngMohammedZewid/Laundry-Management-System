import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { itemCategories, items, services } from '@/db/schema';
import { CatalogError, ITEM_NAME_MAX, cleanName, nameKey, validateBilingualNames, validatePrice } from '@/lib/catalog';

export interface ItemInput {
  nameAr: string;
  nameEn: string;
  categoryId: number;
  isActive: boolean;
}

/** Validates an item create/update body; throws CatalogError (400) when invalid. */
export function readItemInput(body: unknown): ItemInput {
  const names = validateBilingualNames(body, ITEM_NAME_MAX);
  if (!names.ok) throw new CatalogError(names.error, 400);

  const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const categoryId = Number(raw.categoryId);
  if (!Number.isInteger(categoryId) || categoryId <= 0) throw new CatalogError('CATEGORY_REQUIRED', 400);

  return {
    nameAr: names.nameAr,
    nameEn: names.nameEn,
    categoryId,
    isActive: typeof raw.isActive === 'boolean' ? raw.isActive : true,
  };
}

/**
 * Prices sent with a new item: { [serviceId]: price }. Empty values mean "not offered"
 * and are skipped; every other value must be a valid price. Throws CatalogError (400)
 * naming the service whose price is wrong.
 */
export function readItemPrices(raw: unknown): Array<{ serviceId: number; price: string }> {
  if (raw === null || raw === undefined) return [];
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new CatalogError('PRICE_INVALID', 400);

  const prices: Array<{ serviceId: number; price: string }> = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === null || value === undefined || String(value).trim() === '') continue;
    const serviceId = Number(key);
    if (!Number.isInteger(serviceId) || serviceId <= 0) throw new CatalogError('SERVICE_NOT_FOUND', 400);
    const parsed = validatePrice(value);
    if (!parsed.ok) throw new CatalogError(parsed.error, 400, { serviceId });
    prices.push({ serviceId, price: parsed.price });
  }
  return prices;
}

/** The category, which must exist; returns its names for the item's copies. */
export async function loadCategory(executor: any, categoryId: number) {
  const [category] = await executor
    .select({ id: itemCategories.id, nameAr: itemCategories.nameAr, nameEn: itemCategories.nameEn, isActive: itemCategories.isActive })
    .from(itemCategories)
    .where(eq(itemCategories.id, categoryId))
    .limit(1);
  if (!category) throw new CatalogError('CATEGORY_NOT_FOUND', 400);
  return category;
}

/**
 * Another item with the same Arabic or English name in the same category. The same
 * name in different categories is allowed (a men's shirt and a women's shirt).
 */
export async function findDuplicateItem(executor: any, input: Pick<ItemInput, 'nameAr' | 'nameEn' | 'categoryId'>, excludeId?: number) {
  const conditions = [
    eq(items.categoryId, input.categoryId),
    sql`(lower(regexp_replace(btrim(${items.nameAr}), '\\s+', ' ', 'g')) = ${nameKey(cleanName(input.nameAr))}
      OR lower(regexp_replace(btrim(${items.nameEn}), '\\s+', ' ', 'g')) = ${nameKey(cleanName(input.nameEn))})`,
  ];
  if (excludeId) conditions.push(ne(items.id, excludeId));

  const [duplicate] = await executor
    .select({ id: items.id, nameAr: items.nameAr, nameEn: items.nameEn })
    .from(items)
    .where(and(...conditions))
    .limit(1);
  return duplicate ?? null;
}

/** Every service in the list must exist; returns the ones that do. */
export async function assertServicesExist(executor: any, serviceIds: number[]) {
  if (serviceIds.length === 0) return;
  const found = await executor.select({ id: services.id }).from(services).where(inArray(services.id, serviceIds));
  const foundIds = new Set(found.map((row: { id: number }) => row.id));
  const missing = serviceIds.find((id) => !foundIds.has(id));
  if (missing) throw new CatalogError('SERVICE_NOT_FOUND', 400, { serviceId: missing });
}
