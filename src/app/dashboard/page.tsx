'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useLocale } from '@/contexts/LocaleContext';
import { useAuth } from '@/contexts/AuthContext';
import { useEffect, useState } from 'react';
import { formatCurrency } from '@/lib/utils';

interface DashboardStats {
  totalOrders: number;
  pendingOrders: number;
  todayOrders: number;
  totalCustomers: number;
  activeWorkers: number;
  todayRevenue: number;
  todayActualCollection: number;
  deliveryPredictedOrders: {
    orderId: number;
    orderNumber: string;
    customerName: string;
    deliveryAddress: string;
    predictedDeliveryDate: string;
  }[];
  predictedDeliverySummary: {
    today: number;
    tomorrow: number;
    after2Days: number;
  };
}

export default function DashboardPage() {
  const { t, locale } = useLocale();
  const { user } = useAuth();
  const [stats, setStats] = useState<DashboardStats>({
    totalOrders: 0,
    pendingOrders: 0,
    todayOrders: 0,
    totalCustomers: 0,
    activeWorkers: 0,
    todayRevenue: 0,
    todayActualCollection: 0,
    deliveryPredictedOrders: [],
    predictedDeliverySummary: {
      today: 0,
      tomorrow: 0,
      after2Days: 0,
    },
  });
  const [isStatsLoading, setIsStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;

    if (user.role !== 'admin') {
      setStatsError(null);
      setIsStatsLoading(false);
      return;
    }

    let cancelled = false;

    const loadStats = async () => {
      setIsStatsLoading(true);
      setStatsError(null);

      try {
        const response = await fetch('/api/dashboard/stats', {
          cache: 'no-store',
        });

        if (!response.ok) {
          const data = await response.json().catch(() => ({ error: 'Failed to load stats' }));
          throw new Error(data.error || 'Failed to load stats');
        }

        const data = await response.json();

        if (!cancelled) {
          setStats({
            totalOrders: Number(data.totalOrders || 0),
            pendingOrders: Number(data.pendingOrders || 0),
            todayOrders: Number(data.todayOrders || 0),
            totalCustomers: Number(data.totalCustomers || 0),
            activeWorkers: Number(data.activeWorkers || 0),
            todayRevenue: Number(data.todayRevenue || 0),
            todayActualCollection: Number(data.todayActualCollection || 0),
            deliveryPredictedOrders: Array.isArray(data.deliveryPredictedOrders)
              ? data.deliveryPredictedOrders.map((entry: any) => ({
                  orderId: Number(entry.orderId || 0),
                  orderNumber: String(entry.orderNumber || '-'),
                  customerName: String(entry.customerName || '-'),
                  deliveryAddress: String(entry.deliveryAddress || '-'),
                  predictedDeliveryDate: String(entry.predictedDeliveryDate || ''),
                }))
              : [],
            predictedDeliverySummary: {
              today: Number(data.predictedDeliverySummary?.today || 0),
              tomorrow: Number(data.predictedDeliverySummary?.tomorrow || 0),
              after2Days: Number(data.predictedDeliverySummary?.after2Days || 0),
            },
          });
        }
      } catch (error) {
        if (!cancelled) {
          setStatsError(error instanceof Error ? error.message : 'Failed to load stats');
        }
      } finally {
        if (!cancelled) {
          setIsStatsLoading(false);
        }
      }
    };

    loadStats();

    return () => {
      cancelled = true;
    };
  }, [user]);

  const statCards = [
    {
      title: locale === 'en' ? 'Total Orders' : 'إجمالي الطلبات',
      value: stats.totalOrders,
      description: locale === 'en' ? 'All orders in the system.' : 'إجمالي كل الطلبات المسجلة في النظام.',
      icon: '📦',
      color: 'bg-blue-500',
    },
    {
      title: locale === 'en' ? 'Pending Orders' : 'الطلبات المعلقة',
      value: stats.pendingOrders,
      description: locale === 'en' ? 'Orders still waiting to be processed.' : 'طلبات لم تبدأ أو لم تكتمل بعد.',
      icon: '⏳',
      color: 'bg-yellow-500',
    },
    {
      title: locale === 'en' ? 'Today Orders' : 'طلبات اليوم',
      value: stats.todayOrders,
      description: locale === 'en' ? 'Orders created today.' : 'عدد الطلبات التي تم إنشاؤها اليوم.',
      icon: '📅',
      color: 'bg-green-500',
    },
    {
      title: locale === 'en' ? 'Total Customers' : 'إجمالي العملاء',
      value: stats.totalCustomers,
      description: locale === 'en' ? 'All registered customers.' : 'إجمالي العملاء المسجلين.',
      icon: '👥',
      color: 'bg-purple-500',
    },
    {
      title: locale === 'en' ? 'Active Workers' : 'العمال النشطين',
      value: stats.activeWorkers,
      description: locale === 'en' ? 'Workers currently marked as active.' : 'العمال الذين حالتهم نشطة حالياً.',
      icon: '👷',
      color: 'bg-indigo-500',
    },
    {
      title: locale === 'en' ? 'Today Revenue' : 'إيرادات اليوم',
      value: formatCurrency(stats.todayRevenue, locale),
      description: locale === 'en' ? 'Sales value from today\'s non-cancelled orders.' : 'قيمة مبيعات الطلبات المنشأة اليوم (مع استبعاد الملغاة).',
      icon: '💰',
      color: 'bg-green-600',
    },
    {
      title: locale === 'en' ? 'Actual Collected Today' : 'المقبوض الفعلي اليوم',
      value: formatCurrency(stats.todayActualCollection, locale),
      description: locale === 'en' ? 'Net cash-in today: payments minus refunds.' : 'صافي المقبوض اليوم: المدفوعات ناقص المرتجعات.',
      icon: '🏦',
      color: 'bg-emerald-700',
    },
  ];

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Welcome Header */}
        <div className="bg-white rounded-lg shadow-sm p-6">
          <h2 className="text-2xl font-bold text-gray-800">
            {t('common.welcome')}, {user?.fullName}!
          </h2>
          <p className="text-gray-600 mt-1">
            {locale === 'en' 
              ? 'Here\'s an overview of your laundry operations today.' 
              : 'إليك نظرة عامة على عمليات المغسلة اليوم.'}
          </p>
        </div>

        {/* Stats Grid (admin only) */}
        {user?.role === 'admin' ? (
          isStatsLoading ? (
            <div className="bg-white rounded-lg shadow-sm p-6 text-gray-600">
              {locale === 'en' ? 'Loading analytics...' : 'جاري تحميل التحليلات...'}
            </div>
          ) : statsError ? (
            <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-red-700">
              {locale === 'en' ? `Unable to load dashboard stats: ${statsError}` : `تعذر تحميل إحصائيات لوحة التحكم: ${statsError}`}
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {statCards.map((card, index) => (
                  <div
                    key={index}
                    className="bg-white rounded-lg shadow-sm p-6 border border-gray-200 hover:shadow-md transition-shadow"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-gray-600 mb-1">{card.title}</p>
                        <p className="text-3xl font-bold text-gray-800">{card.value}</p>
                        <p className="mt-1 text-xs text-gray-500">{card.description}</p>
                      </div>
                      <div className={`${card.color} text-white text-3xl p-4 rounded-lg`}>
                        {card.icon}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className="bg-white rounded-lg shadow-sm p-6 border border-gray-200">
                  <h3 className="text-lg font-semibold text-gray-800 mb-4">
                    {locale === 'en' ? 'Delivery Orders by Predicted Date' : 'طلبات التوصيل حسب التاريخ المتوقع'}
                  </h3>
                  {stats.deliveryPredictedOrders.length === 0 ? (
                    <div className="rounded-md border border-gray-200 bg-gray-50 px-4 py-6 text-center text-sm text-gray-600">
                      {locale === 'en' ? 'No delivery orders with predicted dates.' : 'لا توجد طلبات توصيل بتاريخ متوقع.'}
                    </div>
                  ) : (
                    <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                      {stats.deliveryPredictedOrders.map((entry) => (
                        <div key={`${entry.orderId}-${entry.predictedDeliveryDate}`} className="rounded-md border border-gray-200 bg-gray-50 px-4 py-3">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-sm font-semibold text-gray-900">
                              {locale === 'en' ? 'Order ID' : 'رقم الطلب'}: {entry.orderId}
                            </span>
                            <span className="text-xs font-medium text-gray-600">
                              {entry.predictedDeliveryDate}
                            </span>
                          </div>
                          <div className="mt-2 text-sm text-gray-700">
                            <div>
                              {locale === 'en' ? 'Client' : 'العميل'}: {entry.customerName}
                            </div>
                            <div className="mt-1">
                              {locale === 'en' ? 'Address' : 'العنوان'}: {entry.deliveryAddress}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-white rounded-lg shadow-sm p-6 border border-gray-200">
                  <h3 className="text-lg font-semibold text-gray-800 mb-4">
                    {locale === 'en' ? 'Predicted Delivery Date Summary' : 'ملخص مواعيد التسليم المتوقعة'}
                  </h3>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between rounded-md border border-red-200 bg-red-50 px-4 py-3">
                      <span className="font-medium text-red-700">
                        {locale === 'en' ? 'Today' : 'اليوم'}
                      </span>
                      <span className="text-xl font-bold text-red-800">
                        {stats.predictedDeliverySummary.today}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-md border border-orange-200 bg-orange-50 px-4 py-3">
                      <span className="font-medium text-orange-700">
                        {locale === 'en' ? 'Tomorrow' : 'غداً'}
                      </span>
                      <span className="text-xl font-bold text-orange-800">
                        {stats.predictedDeliverySummary.tomorrow}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-md border border-yellow-200 bg-yellow-50 px-4 py-3">
                      <span className="font-medium text-yellow-700">
                        {locale === 'en' ? 'After 2 Days' : 'بعد يومين'}
                      </span>
                      <span className="text-xl font-bold text-yellow-800">
                        {stats.predictedDeliverySummary.after2Days}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )
        ) : null}

        {/* Quick Actions */}
        <div className="bg-white rounded-lg shadow-sm p-6">
          <h3 className="text-lg font-semibold text-gray-800 mb-4">
            {locale === 'en' ? 'Quick Actions' : 'إجراءات سريعة'}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <a
              href="/dashboard/orders/new"
              className="p-4 border-2 border-dashed border-gray-300 rounded-lg hover:border-blue-500 hover:bg-blue-50 transition-colors text-center"
            >
              <div className="text-3xl mb-2">➕</div>
              <div className="font-medium text-gray-700">
                {locale === 'en' ? 'New Order' : 'طلب جديد'}
              </div>
            </a>
            <a
              href="/dashboard/customers?action=new"
              className="p-4 border-2 border-dashed border-gray-300 rounded-lg hover:border-blue-500 hover:bg-blue-50 transition-colors text-center"
            >
              <div className="text-3xl mb-2">👤</div>
              <div className="font-medium text-gray-700">
                {locale === 'en' ? 'Add Customer' : 'إضافة عميل'}
              </div>
            </a>
            <a
              href="/dashboard/pos"
              className="p-4 border-2 border-dashed border-gray-300 rounded-lg hover:border-blue-500 hover:bg-blue-50 transition-colors text-center"
            >
              <div className="text-3xl mb-2">💵</div>
              <div className="font-medium text-gray-700">
                {locale === 'en' ? 'Open POS' : 'فتح نقطة البيع'}
              </div>
            </a>
            <a
              href="/dashboard/invoices"
              className="p-4 border-2 border-dashed border-gray-300 rounded-lg hover:border-blue-500 hover:bg-blue-50 transition-colors text-center"
            >
              <div className="text-3xl mb-2">📄</div>
              <div className="font-medium text-gray-700">
                {locale === 'en' ? 'View Invoices' : 'عرض الفواتير'}
              </div>
            </a>
          </div>
        </div>

        {/* Recent Orders (placeholder) */}
        <div className="bg-white rounded-lg shadow-sm p-6">
          <h3 className="text-lg font-semibold text-gray-800 mb-4">
            {locale === 'en' ? 'Recent Orders' : 'الطلبات الأخيرة'}
          </h3>
          <div className="text-center text-gray-500 py-8">
            {locale === 'en' 
              ? 'No recent orders to display.' 
              : 'لا توجد طلبات حديثة لعرضها.'}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
