import { and, ne, or, sql } from 'drizzle-orm';
import { services } from '@/db/schema';
import { CatalogError, DESCRIPTION_MAX, cleanName, nameKey, validateBilingualNames } from '@/lib/catalog';

export interface ServiceInput {
  nameAr: string;
  nameEn: string;
  descriptionAr: string | null;
  descriptionEn: string | null;
  isActive: boolean;
}

/** Validates a service create/update body; throws CatalogError (400) when invalid. */
export function readServiceInput(body: unknown, maxNameLength: number): ServiceInput {
  const names = validateBilingualNames(body, maxNameLength);
  if (!names.ok) throw new CatalogError(names.error, 400);

  const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const descriptionAr = typeof raw.descriptionAr === 'string' ? raw.descriptionAr.trim() : '';
  const descriptionEn = typeof raw.descriptionEn === 'string' ? raw.descriptionEn.trim() : '';
  if (descriptionAr.length > DESCRIPTION_MAX || descriptionEn.length > DESCRIPTION_MAX) {
    throw new CatalogError('DESCRIPTION_TOO_LONG', 400);
  }

  return {
    nameAr: names.nameAr,
    nameEn: names.nameEn,
    descriptionAr: descriptionAr || null,
    descriptionEn: descriptionEn || null,
    isActive: typeof raw.isActive === 'boolean' ? raw.isActive : true,
  };
}

/** Another service with the same Arabic or English name (case and spacing ignored). */
export async function findDuplicateService(executor: any, input: Pick<ServiceInput, 'nameAr' | 'nameEn'>, excludeId?: number) {
  const sameName = or(
    sql`lower(regexp_replace(btrim(${services.nameAr}), '\\s+', ' ', 'g')) = ${nameKey(cleanName(input.nameAr))}`,
    sql`lower(regexp_replace(btrim(${services.nameEn}), '\\s+', ' ', 'g')) = ${nameKey(cleanName(input.nameEn))}`,
  );
  const [duplicate] = await executor
    .select({ id: services.id, nameAr: services.nameAr, nameEn: services.nameEn })
    .from(services)
    .where(excludeId ? and(ne(services.id, excludeId), sameName) : sameName)
    .limit(1);
  return duplicate ?? null;
}
