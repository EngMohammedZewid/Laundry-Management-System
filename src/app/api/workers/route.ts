import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { workers, activityLogs } from '@/db/schema';
import { getAuthUser, isManagerOrAbove } from '@/lib/auth';
import { desc, eq, ilike, or } from 'drizzle-orm';

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const search = searchParams.get('search');
    const activeOnly = searchParams.get('active') === 'true';

    let query = db.select().from(workers);

    if (search) {
      query = query.where(
        or(
          ilike(workers.name, `%${search}%`),
          ilike(workers.phone ?? '', `%${search}%`),
          ilike(workers.role ?? '', `%${search}%`)
        )
      ) as typeof query;
    }

    if (activeOnly) {
      query = (query.where(eq(workers.isActive, true)) as typeof query) || query;
    }

    const result = await query.orderBy(desc(workers.createdAt));

    // Cashiers need the list to assign workers to orders, but not wages, phones or notes.
    if (!isManagerOrAbove(user)) {
      return NextResponse.json(result.map((w) => ({ id: w.id, name: w.name, role: w.role, isActive: w.isActive })));
    }
    return NextResponse.json(result);
  } catch (error) {
    console.error('Get workers error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user || !isManagerOrAbove(user)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { name, phone, role, hourlyRate, monthlyWage, notes, isActive } = body;

    if (!name || !name.trim()) {
      return NextResponse.json({ error: 'Name is required' }, { status: 400 });
    }

    const [worker] = await db.insert(workers).values({
      name: name.trim(),
      phone: phone ? phone.trim() : null,
      role: role ? role.trim() : null,
      hourlyRate: hourlyRate !== null && hourlyRate !== undefined && hourlyRate !== '' ? String(hourlyRate) : null,
      monthlyWage: monthlyWage !== null && monthlyWage !== undefined && monthlyWage !== '' ? String(monthlyWage) : null,
      notes: notes ? notes.trim() : null,
      isActive: typeof isActive === 'boolean' ? isActive : true,
    }).returning();

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'create_worker',
      entityType: 'worker',
      entityId: worker.id,
      details: { name: worker.name },
    });

    return NextResponse.json(worker);
  } catch (error) {
    console.error('Create worker error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
