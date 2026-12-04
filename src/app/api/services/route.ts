import { NextRequest, NextResponse } from 'next/server';
import { db, ensureCatalogSchema } from '@/db';
import { services, activityLogs } from '@/db/schema';
import { getAuthUser } from '@/lib/auth';
import { asc, eq } from 'drizzle-orm';
import { CatalogError, SERVICE_NAME_MAX } from '@/lib/catalog';
import { assertCatalogManager, catalogErrorResponse, isUniqueViolation } from '@/lib/catalog-server';
import { findDuplicateService, readServiceInput } from '@/lib/catalog-services';
import { detectRequestLocale } from '@/lib/request-locale';

export async function GET(request: NextRequest) {
  try {
    await ensureCatalogSchema();
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const activeOnly = searchParams.get('active') === 'true';

    const result = await db
      .select()
      .from(services)
      .where(activeOnly ? eq(services.isActive, true) : undefined)
      .orderBy(asc(services.id));

    return NextResponse.json(result);
  } catch (error) {
    console.error('Get services error:', error);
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

    const input = readServiceInput(await request.json().catch(() => null), SERVICE_NAME_MAX);

    const duplicate = await findDuplicateService(db, input);
    if (duplicate) throw new CatalogError('DUPLICATE_NAME', 409, { existing: duplicate });

    const [service] = await db.insert(services).values(input).returning();

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'create_service',
      entityType: 'service',
      entityId: service.id,
      details: { nameEn: service.nameEn, nameAr: service.nameAr },
    });

    return NextResponse.json(service);
  } catch (error) {
    if (isUniqueViolation(error)) {
      return catalogErrorResponse(new CatalogError('DUPLICATE_NAME', 409), locale)!;
    }
    const known = catalogErrorResponse(error, locale);
    if (known) return known;
    console.error('Create service error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
