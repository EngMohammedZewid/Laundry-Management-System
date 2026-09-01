import { NextResponse } from 'next/server';
import { and, asc, eq, gte, isNotNull, lt, ne, sql } from 'drizzle-orm';
import { db } from '@/db';
import { customers, invoicePayments, orders, workers } from '@/db/schema';
import { getAuthUser, isAdmin } from '@/lib/auth';

export async function GET() {
  try {
    const user = await getAuthUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!isAdmin(user)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const tomorrowStart = new Date(todayStart);
    tomorrowStart.setDate(tomorrowStart.getDate() + 1);

    const dayAfterTomorrowStart = new Date(todayStart);
    dayAfterTomorrowStart.setDate(dayAfterTomorrowStart.getDate() + 2);

    const formatDateKey = (date: Date) => {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    };

    const todayKey = formatDateKey(todayStart);
    const tomorrowKey = formatDateKey(tomorrowStart);
    const dayAfterTomorrowKey = formatDateKey(dayAfterTomorrowStart);

    const [totalOrdersRow] = await db
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(orders);

    const [pendingOrdersRow] = await db
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(orders)
      .where(eq(orders.status, 'pending'));

    const [todayOrdersRow] = await db
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(orders)
      .where(and(gte(orders.createdAt, todayStart), lt(orders.createdAt, tomorrowStart)));

    const [totalCustomersRow] = await db
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(customers);

    const [activeWorkersRow] = await db
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(workers)
      .where(eq(workers.isActive, true));

    const [todayRevenueRow] = await db
      .select({
        revenue: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text`,
      })
      .from(orders)
      .where(
        and(
          gte(orders.createdAt, todayStart),
          lt(orders.createdAt, tomorrowStart),
          ne(orders.status, 'cancelled')
        )
      );

    const [todayActualCollectionRow] = await db
      .select({
        collected: sql<string>`(
          coalesce(sum(case when ${invoicePayments.isRefund} = false then ${invoicePayments.amount} else 0 end), 0)
          -
          coalesce(sum(case when ${invoicePayments.isRefund} = true then ${invoicePayments.amount} else 0 end), 0)
        )::text`,
      })
      .from(invoicePayments)
      .where(
        and(
          gte(invoicePayments.paymentDate, todayStart),
          lt(invoicePayments.paymentDate, tomorrowStart)
        )
      );

    const [predictedTodayRow] = await db
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(orders)
      .where(eq(orders.predictedDeliveryDate, todayKey));

    const [predictedTomorrowRow] = await db
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(orders)
      .where(eq(orders.predictedDeliveryDate, tomorrowKey));

    const [predictedDayAfterTomorrowRow] = await db
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(orders)
      .where(eq(orders.predictedDeliveryDate, dayAfterTomorrowKey));

    const deliveryPredictedOrders = await db
      .select({
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        customerName: customers.name,
        deliveryAddress: orders.deliveryAddress,
        predictedDeliveryDate: orders.predictedDeliveryDate,
      })
      .from(orders)
      .leftJoin(customers, eq(orders.customerId, customers.id))
      .where(
        and(
          eq(orders.deliveryMethod, 'delivery'),
          isNotNull(orders.predictedDeliveryDate)
        )
      )
      .orderBy(asc(orders.predictedDeliveryDate), asc(orders.id));

    return NextResponse.json({
      totalOrders: Number(totalOrdersRow?.count || 0),
      pendingOrders: Number(pendingOrdersRow?.count || 0),
      todayOrders: Number(todayOrdersRow?.count || 0),
      totalCustomers: Number(totalCustomersRow?.count || 0),
      activeWorkers: Number(activeWorkersRow?.count || 0),
      todayRevenue: Number(todayRevenueRow?.revenue || 0),
      todayActualCollection: Number(todayActualCollectionRow?.collected || 0),
      predictedDeliverySummary: {
        today: Number(predictedTodayRow?.count || 0),
        tomorrow: Number(predictedTomorrowRow?.count || 0),
        after2Days: Number(predictedDayAfterTomorrowRow?.count || 0),
      },
      deliveryPredictedOrders: deliveryPredictedOrders.map((order) => ({
        orderId: order.orderId,
        orderNumber: order.orderNumber,
        customerName: order.customerName || '-',
        deliveryAddress: order.deliveryAddress || '-',
        predictedDeliveryDate: order.predictedDeliveryDate,
      })),
    });
  } catch (error) {
    console.error('Get dashboard stats error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}