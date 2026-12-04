import { NextRequest, NextResponse } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { db, ensureCatalogSchema } from '@/db';
import { activityLogs, services } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { CatalogError, SERVICE_NAME_MAX } from '@/lib/catalog';
import { assertCatalogManager, catalogErrorResponse, parseId } from '@/lib/catalog-server';
import { findDuplicateService, readServiceInput } from '@/lib/catalog-services';
import { detectRequestLocale } from '@/lib/request-locale';

/**
 * Edit a service or turn it on/off. Body: { nameAr, nameEn, descriptionAr, descriptionEn, isActive }.
 * Services are never deleted: past orders point at them. A stopped service no longer
 * shows on the new order page and can't be ordered.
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
    if (!id) throw new CatalogError('SERVICE_NOT_FOUND', 404);

    const input = readServiceInput(await request.json().catch(() => null), SERVICE_NAME_MAX);

    const duplicate = await findDuplicateService(db, input, id);
    if (duplicate) throw new CatalogError('DUPLICATE_NAME', 409, { existing: duplicate });

    const [service] = await db
      .update(services)
      .set({ ...input, updatedAt: sql`now()` })
      .where(eq(services.id, id))
      .returning();
    if (!service) throw new CatalogError('SERVICE_NOT_FOUND', 404);

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'update_service',
      entityType: 'service',
      entityId: id,
      details: { nameEn: service.nameEn, nameAr: service.nameAr, isActive: service.isActive },
    });

    return NextResponse.json(service);
  } catch (error) {
    const known = catalogErrorResponse(error, locale);
    if (known) return known;
    console.error('Update service error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
