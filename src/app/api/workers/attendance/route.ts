import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { workerAttendance, workers } from '@/db/schema';
import { getAuthUser, isManagerOrAbove } from '@/lib/auth';
import { and, desc, eq, gte, lt } from 'drizzle-orm';
import { businessDateTimeToInstant, businessDayBounds } from '@/lib/business-time';

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Accepts "HH:MM" (Cairo wall-clock time on `dateKey`) or a full ISO timestamp. */
function parseAttendanceTime(dateKey: string, value: unknown): Date | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).trim();
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(text)) {
    return businessDateTimeToInstant(dateKey, text) ?? undefined;
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function getHoursWorked(checkIn: Date | string | null, checkOut: Date | string | null) {
  if (!checkIn || !checkOut) return null;

  const start = new Date(checkIn).getTime();
  const end = new Date(checkOut).getTime();

  if (Number.isNaN(start) || Number.isNaN(end) || end < start) {
    return null;
  }

  return ((end - start) / (1000 * 60 * 60)).toFixed(2);
}

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // Wages, advances and attendance are for managers and admins only.
    if (!isManagerOrAbove(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const workerIdParam = request.nextUrl.searchParams.get('workerId');
    const dateParam = request.nextUrl.searchParams.get('date');
    const workerId = workerIdParam ? Number(workerIdParam) : null;

    let query = db.select().from(workerAttendance);

    if (workerId) {
      query = query.where(eq(workerAttendance.workerId, workerId)) as typeof query;
    }

    if (dateParam && DATE_KEY_PATTERN.test(dateParam)) {
      const { start, end } = businessDayBounds(dateParam);
      query = query.where(and(gte(workerAttendance.date, start), lt(workerAttendance.date, end))) as typeof query;
    }

    const result = await query.orderBy(desc(workerAttendance.date), desc(workerAttendance.checkIn ?? workerAttendance.createdAt));
    return NextResponse.json(result);
  } catch (error) {
    console.error('Get worker attendance error:', error);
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
    const { workerId, date, checkIn, checkOut, notes } = body;

    if (!workerId || !date) {
      return NextResponse.json({ error: 'Worker ID and date are required' }, { status: 400 });
    }

    const workerIdNumber = Number(workerId);
    const [worker] = await db
      .select()
      .from(workers)
      .where(eq(workers.id, workerIdNumber))
      .limit(1);

    if (!worker) {
      return NextResponse.json({ error: 'Worker not found' }, { status: 404 });
    }

    const dateKey = String(date).trim().slice(0, 10);
    const attendanceDate = DATE_KEY_PATTERN.test(dateKey) ? businessDateTimeToInstant(dateKey) : null;
    if (!attendanceDate) {
      return NextResponse.json({ error: 'Invalid date' }, { status: 400 });
    }

    const parsedCheckIn = parseAttendanceTime(dateKey, checkIn);
    const parsedCheckOut = parseAttendanceTime(dateKey, checkOut);

    if (parsedCheckIn === undefined || parsedCheckOut === undefined) {
      return NextResponse.json({ error: 'Invalid check-in or check-out time' }, { status: 400 });
    }

    if (parsedCheckIn && parsedCheckOut && parsedCheckOut < parsedCheckIn) {
      return NextResponse.json({ error: 'Check-out time cannot be earlier than check-in time' }, { status: 400 });
    }

    const [attendance] = await db.insert(workerAttendance).values({
      workerId: workerIdNumber,
      date: attendanceDate,
      checkIn: parsedCheckIn,
      checkOut: parsedCheckOut,
      hoursWorked: getHoursWorked(parsedCheckIn, parsedCheckOut) ? String(getHoursWorked(parsedCheckIn, parsedCheckOut)) : null,
      notes: notes ? String(notes).trim() : null,
      createdById: user.id,
    }).returning();

    return NextResponse.json(attendance);
  } catch (error) {
    console.error('Create worker attendance error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
