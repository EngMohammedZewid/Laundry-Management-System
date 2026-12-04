import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { workers, activityLogs } from '@/db/schema';
import { getAuthUser, isManagerOrAbove } from '@/lib/auth';
import { eq } from 'drizzle-orm';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // Wages, advances and attendance are for managers and admins only.
    if (!isManagerOrAbove(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await params;
    const [worker] = await db
      .select()
      .from(workers)
      .where(eq(workers.id, parseInt(id)))
      .limit(1);

    if (!worker) {
      return NextResponse.json({ error: 'Worker not found' }, { status: 404 });
    }

    return NextResponse.json(worker);
  } catch (error) {
    console.error('Get worker error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser();
    if (!user || !isManagerOrAbove(user)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json();
    const {
      name,
      phone,
      role,
      hourlyRate,
      monthlyWage,
      notes,
      isActive,
    } = body;

    if (!name || !name.trim()) {
      return NextResponse.json({ error: 'Name is required' }, { status: 400 });
    }

    const [worker] = await db
      .update(workers)
      .set({
        name: name.trim(),
        phone: phone ? phone.trim() : null,
        role: role ? role.trim() : null,
        hourlyRate: hourlyRate !== null && hourlyRate !== undefined && hourlyRate !== ''
          ? String(hourlyRate)
          : null,
        monthlyWage: monthlyWage !== null && monthlyWage !== undefined && monthlyWage !== ''
          ? String(monthlyWage)
          : null,
        notes: notes ? notes.trim() : null,
        isActive: typeof isActive === 'boolean' ? isActive : true,
        updatedAt: new Date(),
      })
      .where(eq(workers.id, parseInt(id)))
      .returning();

    if (!worker) {
      return NextResponse.json({ error: 'Worker not found' }, { status: 404 });
    }

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'update_worker',
      entityType: 'worker',
      entityId: worker.id,
      details: { name: worker.name },
    });

    return NextResponse.json(worker);
  } catch (error) {
    console.error('Update worker error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser();
    if (!user || !isManagerOrAbove(user)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const [worker] = await db
      .delete(workers)
      .where(eq(workers.id, parseInt(id)))
      .returning();

    if (!worker) {
      return NextResponse.json({ error: 'Worker not found' }, { status: 404 });
    }

    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'delete_worker',
      entityType: 'worker',
      entityId: worker.id,
      details: { name: worker.name },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Delete worker error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
