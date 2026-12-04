import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { workerTransactions, workers } from '@/db/schema';
import { getAuthUser, isManagerOrAbove } from '@/lib/auth';
import { desc, eq } from 'drizzle-orm';
import { businessDateTimeToInstant } from '@/lib/business-time';

const allowedTransactionTypes = ['wage', 'advance', 'deduction', 'bonus'];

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
    const workerId = workerIdParam ? Number(workerIdParam) : null;

    let query = db.select().from(workerTransactions);

    if (workerId) {
      query = query.where(eq(workerTransactions.workerId, workerId)) as typeof query;
    }

    const result = await query.orderBy(desc(workerTransactions.transactionDate), desc(workerTransactions.createdAt));
    return NextResponse.json(result);
  } catch (error) {
    console.error('Get payroll transactions error:', error);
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
    const { workerId, transactionType, amount, description, transactionDate } = body;

    if (!workerId || !transactionType || !amount) {
      return NextResponse.json({ error: 'Worker ID, transaction type, and amount are required' }, { status: 400 });
    }

    if (!allowedTransactionTypes.includes(transactionType)) {
      return NextResponse.json({ error: 'Invalid transaction type' }, { status: 400 });
    }

    const amountNumber = Number(amount);
    if (Number.isNaN(amountNumber) || amountNumber <= 0) {
      return NextResponse.json({ error: 'Amount must be a positive number' }, { status: 400 });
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

    // A bare YYYY-MM-DD from the form names a Cairo calendar day.
    const parsedTransactionDate = !transactionDate
      ? new Date()
      : /^\d{4}-\d{2}-\d{2}$/.test(String(transactionDate).trim())
        ? businessDateTimeToInstant(String(transactionDate).trim())
        : new Date(String(transactionDate));
    if (!parsedTransactionDate || Number.isNaN(parsedTransactionDate.getTime())) {
      return NextResponse.json({ error: 'Invalid transaction date' }, { status: 400 });
    }

    const [record] = await db.insert(workerTransactions).values({
      workerId: workerIdNumber,
      transactionType,
      amount: String(amountNumber.toFixed(2)),
      description: description ? String(description).trim() : null,
      transactionDate: parsedTransactionDate,
      createdById: user.id,
    }).returning();

    return NextResponse.json(record);
  } catch (error) {
    console.error('Create payroll transaction error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
