'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useLocale } from '@/contexts/LocaleContext';
import { useEffect, useRef, useState } from 'react';
import { resolveAssignmentStage } from '@/lib/order-workers';
import { formatCurrency, formatDate } from '@/lib/utils';

interface Order {
  order: any;
  customer: any;
  createdBy: any;
  assignedWorkers?: any[];
}

interface Worker {
  id: number;
  name: string;
  role?: string | null;
}

export default function OrdersPage() {
  const { t, locale } = useLocale();
  const [orders, setOrders] = useState<Order[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const defaultActiveStatuses = ['pending', 'processing'];
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(defaultActiveStatuses);
  const [isStatusMenuOpen, setIsStatusMenuOpen] = useState(false);
  const [customerNameSearch, setCustomerNameSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [selectedOrderDetails, setSelectedOrderDetails] = useState<any | null>(null);
  const [orderNoteDraft, setOrderNoteDraft] = useState('');
  const [lastSavedNote, setLastSavedNote] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [showNoteSuccess, setShowNoteSuccess] = useState(false);
  const [isDetailsLoading, setIsDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [pendingLocateOrderId, setPendingLocateOrderId] = useState<number | null>(null);
  const [highlightedOrderId, setHighlightedOrderId] = useState<number | null>(null);
  const [locateAnnouncement, setLocateAnnouncement] = useState('');
  const [assignmentDialogOrderId, setAssignmentDialogOrderId] = useState<number | null>(null);
  const [assignmentSearch, setAssignmentSearch] = useState('');
  const [assignmentDepartment, setAssignmentDepartment] = useState('all');
  const [assignmentPendingWorkerId, setAssignmentPendingWorkerId] = useState<number | null>(null);
  const [assignmentSuccessWorkerIdsByOrder, setAssignmentSuccessWorkerIdsByOrder] = useState<Record<number, number[]>>({});
  const [isReadyForDeliveryLoading, setIsReadyForDeliveryLoading] = useState(false);
  const orderRowRefs = useRef<Record<number, HTMLTableRowElement | null>>({});
  const clearHighlightTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearAnnouncementTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteSuccessTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fetchOrders();
    fetchWorkers();
  }, []);

  const fetchOrders = async () => {
    try {
      const response = await fetch('/api/orders');
      if (response.ok) {
        const data = await response.json();
        setOrders(data);
      }
    } catch (error) {
      console.error('Failed to fetch orders:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchWorkers = async () => {
    try {
      const response = await fetch('/api/workers');
      if (response.ok) {
        const data = await response.json();
        setWorkers(data);
      }
    } catch (error) {
      console.error('Failed to fetch workers:', error);
    }
  };

  const openOrderDetails = async (orderId: number) => {
    setSelectedOrderId(orderId);
    setSelectedOrderDetails(null);
    setOrderNoteDraft('');
    setLastSavedNote('');
    setShowNoteSuccess(false);
    setDetailsError(null);
    setIsDetailsLoading(true);

    try {
      const response = await fetch(`/api/orders/${orderId}`);
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to load order details');
      }

      const data = await response.json();
      const nextSavedNote = data?.order?.notes ?? '';
      setSelectedOrderDetails(data);
      setOrderNoteDraft(nextSavedNote);
      setLastSavedNote(nextSavedNote);
    } catch (error) {
      console.error('Failed to load order details:', error);
      setDetailsError(error instanceof Error ? error.message : 'Failed to load order details');
    } finally {
      setIsDetailsLoading(false);
    }
  };

  const closeOrderDetails = () => {
    setSelectedOrderId(null);
    setSelectedOrderDetails(null);
    setOrderNoteDraft('');
    setLastSavedNote('');
    setShowNoteSuccess(false);
    setDetailsError(null);
  };

  const saveOrderNote = async () => {
    if (!selectedOrderId) return;

    try {
      setIsSavingNote(true);
      const response = await fetch(`/api/orders/${selectedOrderId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: orderNoteDraft }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to save order note');
      }

      const updatedOrder = await response.json();
      const savedNote = updatedOrder.notes ?? orderNoteDraft;
      setSelectedOrderDetails((prev: any) => prev ? {
        ...prev,
        order: {
          ...prev.order,
          notes: savedNote,
        },
      } : prev);
      setOrderNoteDraft(savedNote);
      setLastSavedNote(savedNote);
      setShowNoteSuccess(true);

      if (noteSuccessTimeoutRef.current) {
        clearTimeout(noteSuccessTimeoutRef.current);
      }
      noteSuccessTimeoutRef.current = setTimeout(() => {
        setShowNoteSuccess(false);
      }, 1800);
    } catch (error) {
      console.error('Failed to save order note:', error);
      setDetailsError(error instanceof Error ? error.message : 'Failed to save order note');
      setShowNoteSuccess(false);
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleLocateOrder = (orderId: number, orderStatus: string) => {
    setPendingLocateOrderId(orderId);

    const hiddenByActiveFilter = !selectedStatuses.includes(orderStatus);
    if (hiddenByActiveFilter) {
      setSelectedStatuses(defaultActiveStatuses);
    }
  };

  const handleAssignWorkers = async (orderId: number, workerId: number) => {
    if (assignmentPendingWorkerId === workerId) return;

    try {
      setUpdatingId(orderId);
      setAssignmentPendingWorkerId(workerId);
      const worker = workers.find((entry) => entry.id === workerId);
      const stage = resolveAssignmentStage(worker?.name || worker?.role || '', worker?.role || 'general');

      const response = await fetch('/api/orders/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, workerIds: [workerId], stage }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to assign workers');
      }

      setAssignmentSuccessWorkerIdsByOrder((prev) => ({
        ...prev,
        [orderId]: [...(prev[orderId] || []), workerId],
      }));
      await fetchOrders();
      if (selectedOrderId === orderId) {
        await openOrderDetails(orderId);
      }
    } catch (error) {
      console.error('Failed to assign workers:', error);
    } finally {
      setAssignmentPendingWorkerId(null);
      setUpdatingId(null);
    }
  };

  const completeAssignment = async (orderId: number, assignmentId?: number, workerId?: number, stage?: string) => {
    try {
      setUpdatingId(orderId);
      const response = await fetch('/api/orders/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, assignmentId, workerId, stage, action: 'complete' }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to complete assignment');
      }

      await fetchOrders();
      if (selectedOrderId === orderId) {
        await openOrderDetails(orderId);
      }
    } catch (error) {
      console.error('Failed to complete assignment:', error);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleStatusChange = async (orderId: number, status: string) => {
    try {
      setUpdatingId(orderId);
      const response = await fetch(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to update status');
      }

      const updatedOrder = await response.json();

      setOrders((prev) => prev.map((item) => {
        if (item.order.id !== orderId) return item;
        return {
          ...item,
          order: {
            ...item.order,
            ...updatedOrder,
            status: updatedOrder.status ?? item.order.status,
          },
        };
      }));

      if (selectedOrderId === orderId) {
        setSelectedOrderDetails((prev: any) => prev ? {
          ...prev,
          order: {
            ...prev.order,
            ...updatedOrder,
            status: updatedOrder.status ?? prev.order.status,
          },
        } : prev);
      }

      await fetchOrders();
    } catch (error) {
      console.error('Failed to update status:', error);
      if (selectedOrderId === orderId) {
        setDetailsError(error instanceof Error ? error.message : 'Failed to update status');
      }
    } finally {
      setUpdatingId(null);
      setIsReadyForDeliveryLoading(false);
    }
  };

  const normalizedCustomerNameSearch = customerNameSearch.trim().toLowerCase();
  const statusFilterOptions = [
    { value: 'pending', label: t('orders.statuses.pending') },
    { value: 'processing', label: t('orders.statuses.processing') },
    { value: 'completed', label: t('orders.statuses.completed') },
    { value: 'delivered', label: t('orders.statuses.delivered') },
    { value: 'cancelled', label: t('orders.statuses.cancelled') },
  ];

  const toggleStatusFilter = (status: string) => {
    setSelectedStatuses((prev) => {
      const next = prev.includes(status)
        ? prev.filter((item) => item !== status)
        : [...prev, status];

      return next.length > 0 ? next : defaultActiveStatuses;
    });
  };

  const filteredOrders = orders.filter((item) => {
    const matchesStatus = selectedStatuses.includes(item.order.status);
    if (!matchesStatus) return false;

    if (!normalizedCustomerNameSearch) return true;

    const customerName = String(item.customer?.name || '').trim().toLowerCase();
    return customerName.includes(normalizedCustomerNameSearch);
  });

  const activeOrders = orders.filter((item) => item.order.status !== 'delivered' && item.order.status !== 'cancelled');
  const workerGroups = activeOrders.reduce<Record<string, Order[]>>((groups, item) => {
    const workerLabel = item.assignedWorkers?.length
      ? item.assignedWorkers.map((worker: any) => worker?.name || worker?.fullName).join(', ')
      : 'Unassigned';
    if (!groups[workerLabel]) groups[workerLabel] = [];
    groups[workerLabel].push(item);
    return groups;
  }, {});

  const assignmentDepartmentOptions = Array.from(
    new Set(
      workers
        .map((worker) => worker.role?.trim())
        .filter((role): role is string => Boolean(role))
    )
  );

  const filteredAssignmentWorkers = workers.filter((worker) => {
    const matchesSearch = !assignmentSearch || worker.name.toLowerCase().includes(assignmentSearch.toLowerCase());
    const matchesDepartment = assignmentDepartment === 'all' || worker.role === assignmentDepartment;
    return matchesSearch && matchesDepartment;
  });

  const assignmentTargetOrder = assignmentDialogOrderId !== null
    ? orders.find((item) => item.order.id === assignmentDialogOrderId)
    : null;

  const assignedWorkerIdsForPopup = new Set<number>([
    ...(assignmentTargetOrder?.assignedWorkers ?? []).map((worker: any) => Number(worker.id)),
    ...(assignmentDialogOrderId !== null ? assignmentSuccessWorkerIdsByOrder[assignmentDialogOrderId] ?? [] : []),
  ]);

  const handleMarkReadyForDelivery = async () => {
    // Only an order being worked on can be marked ready; pending, delivered or cancelled orders can't.
    if (!selectedOrderId || selectedOrderDetails?.order?.status !== 'processing' || isReadyForDeliveryLoading) {
      return;
    }

    setIsReadyForDeliveryLoading(true);
    await handleStatusChange(selectedOrderId, 'completed');
  };

  const getPaymentStatusLabel = (order: any) => {
    if (order?.paymentMethod === 'partial') return 'Partial';
    if (order?.paymentMethod === 'cash' && order?.paymentSubType === 'pay_on_delivery') return 'Pending';
    if (order?.paymentMethod === 'cash' || order?.paymentMethod === 'visa') return 'Paid';
    return 'Unpaid';
  };

  const getModalPaymentStatusLabel = (order: any) => {
    if (order?.paymentMethod === 'partial') return t('orders.details.paymentStatuses.partiallyPaid');
    if (order?.paymentMethod === 'cash' && order?.paymentSubType === 'pay_on_delivery') return t('orders.details.paymentStatuses.pending');
    if (order?.paymentMethod === 'cash' || order?.paymentMethod === 'visa') return t('orders.details.paymentStatuses.paid');
    return t('orders.details.paymentStatuses.unpaid');
  };

  const getModalPaymentMethodLabel = (order: any) => {
    const method = String(order?.paymentMethod || 'cash').toLowerCase();

    if (method === 'visa') {
      return t('orders.details.paymentMethods.creditCard');
    }

    const mapped: Record<string, string> = {
      cash: t('orders.details.paymentMethods.cash'),
      partial: t('orders.details.paymentMethods.partial'),
      card: t('orders.details.paymentMethods.card'),
    };

    return mapped[method] || method;
  };

  const getModalCashOptionLabel = (order: any) => {
    if (order?.paymentMethod !== 'cash') return null;

    if (order?.paymentSubType === 'pay_on_delivery') {
      return t('orders.details.cashOptions.payOnDelivery');
    }

    return t('orders.details.cashOptions.payNow');
  };

  const serviceNameArabicMap: Record<string, string> = {
    washing: 'غسيل',
    'dry cleaning': 'تنظيف جاف',
    ironing: 'كي',
    laundry: 'غسيل',
    'wash & iron': 'غسيل وكي',
  };

  const itemNameArabicMap: Record<string, string> = {
    suit: 'بدلة',
    abaya: 'عباية',
    shirt: 'قميص',
    't-shirt': 'تي شيرت',
    trousers: 'بنطلون',
    dress: 'فستان',
    jacket: 'جاكيت',
    coat: 'معطف',
  };

  const getLocalizedCatalogName = (
    englishName: string | null | undefined,
    arabicName: string | null | undefined,
    fallbackLabel: string,
    arabicMap: Record<string, string>
  ) => {
    if (locale === 'ar') {
      const ar = arabicName?.trim();
      if (ar) return ar;

      const en = englishName?.trim();
      if (!en) return fallbackLabel;

      return arabicMap[en.toLowerCase()] || en;
    }

    return englishName?.trim() || arabicName?.trim() || fallbackLabel;
  };

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      pending: 'bg-yellow-100 text-yellow-800',
      processing: 'bg-blue-100 text-blue-800',
      ready: 'bg-green-100 text-green-800',
      completed: 'bg-gray-100 text-gray-800',
      delivered: 'bg-emerald-100 text-emerald-800',
      cancelled: 'bg-red-100 text-red-800',
    };
    return colors[status] || 'bg-gray-100 text-gray-800';
  };

  const getDeliveryHighlightClass = (predictedDeliveryDate?: string | null) => {
    if (!predictedDeliveryDate) return 'hover:bg-gray-50';

    const target = new Date(predictedDeliveryDate);
    if (Number.isNaN(target.getTime())) return 'hover:bg-gray-50';

    const today = new Date();
    const targetStart = new Date(target.getFullYear(), target.getMonth(), target.getDate());
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const diffDays = Math.round((targetStart.getTime() - todayStart.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return 'bg-red-50 hover:bg-red-100';
    if (diffDays === 1) return 'bg-orange-50 hover:bg-orange-100';
    if (diffDays === 2) return 'bg-yellow-50 hover:bg-yellow-100';

    return 'hover:bg-gray-50';
  };

  useEffect(() => {
    if (pendingLocateOrderId === null) return;

    const isTargetVisible = filteredOrders.some((item) => item.order.id === pendingLocateOrderId);
    if (!isTargetVisible) return;

    const row = orderRowRefs.current[pendingLocateOrderId];
    if (!row) return;

    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedOrderId(pendingLocateOrderId);
    setLocateAnnouncement(t('orders.workerOrders.orderLocated'));
    setPendingLocateOrderId(null);

    if (clearHighlightTimeoutRef.current) {
      clearTimeout(clearHighlightTimeoutRef.current);
    }
    clearHighlightTimeoutRef.current = setTimeout(() => {
      setHighlightedOrderId(null);
    }, 2600);

    if (clearAnnouncementTimeoutRef.current) {
      clearTimeout(clearAnnouncementTimeoutRef.current);
    }
    clearAnnouncementTimeoutRef.current = setTimeout(() => {
      setLocateAnnouncement('');
    }, 2800);
  }, [filteredOrders, pendingLocateOrderId, t]);

  useEffect(() => {
    return () => {
      if (clearHighlightTimeoutRef.current) {
        clearTimeout(clearHighlightTimeoutRef.current);
      }
      if (clearAnnouncementTimeoutRef.current) {
        clearTimeout(clearAnnouncementTimeoutRef.current);
      }
      if (noteSuccessTimeoutRef.current) {
        clearTimeout(noteSuccessTimeoutRef.current);
      }
    };
  }, []);

  const hasUnsavedNoteChanges = orderNoteDraft !== lastSavedNote;

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <p className="sr-only" aria-live="polite">{locateAnnouncement}</p>

        <div className="flex justify-between items-center">
          <h1 className="text-2xl font-bold text-gray-800">{t('orders.title')}</h1>
          <a
            href="/dashboard/orders/new"
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
          >
            + {t('orders.addOrder')}
          </a>
        </div>

        <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-4" dir="rtl">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div className="flex-1">
              <label className="mb-2 block text-sm font-medium text-gray-700">البحث باسم العميل</label>
              <input
                type="text"
                value={customerNameSearch}
                onChange={(e) => setCustomerNameSearch(e.target.value)}
                placeholder="اكتب اسم العميل..."
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-right text-gray-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div className="relative md:min-w-[260px]">
              <label className="mb-2 block text-sm font-medium text-gray-700">{t('orders.status')}</label>
              <button
                type="button"
                onClick={() => setIsStatusMenuOpen((prev) => !prev)}
                className="flex w-full items-center justify-between rounded-lg border border-gray-300 bg-white px-3 py-2 text-right text-gray-900 shadow-sm transition hover:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <span className="text-sm">
                  {selectedStatuses.length === 0
                    ? 'Pending + In Processing'
                    : statusFilterOptions
                        .filter((option) => selectedStatuses.includes(option.value))
                        .map((option) => option.label)
                        .join(', ')}
                </span>
                <span className="text-xs text-gray-500">▾</span>
              </button>

              {isStatusMenuOpen && (
                <div className="absolute z-20 mt-2 w-full rounded-lg border border-gray-200 bg-white p-3 shadow-lg">
                  <div className="space-y-2">
                    {statusFilterOptions.map((option) => (
                      <label key={option.value} className="flex cursor-pointer items-center justify-between gap-3 rounded px-2 py-1.5 hover:bg-gray-50">
                        <span className="text-sm text-gray-700">{option.label}</span>
                        <input
                          type="checkbox"
                          checked={selectedStatuses.includes(option.value)}
                          onChange={() => {
                            toggleStatusFilter(option.value);
                          }}
                          className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                      </label>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedStatuses(defaultActiveStatuses);
                      setIsStatusMenuOpen(false);
                    }}
                    className="mt-3 w-full rounded border border-gray-200 px-2 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
                  >
                    مسح الاختيارات
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow-sm overflow-hidden">
          {isLoading ? (
            <div className="text-center py-12">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
              <p className="mt-2 text-gray-600">{t('common.loading')}</p>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="text-center py-12 text-gray-500">
              {customerNameSearch.trim() ? 'لا توجد طلبات مطابقة لاسم العميل' : 'No orders found'}
            </div>
          ) : (
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">{t('orders.orderNumber')}</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">{t('orders.customer')}</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">{t('orders.status')}</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">{t('orders.totalAmount')}</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">Delivery</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">Payment</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">{t('common.date')}</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">Actions</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {filteredOrders.map((item) => (
                  <tr
                    key={item.order.id}
                    ref={(row) => {
                      orderRowRefs.current[item.order.id] = row;
                    }}
                    className={highlightedOrderId === item.order.id
                      ? 'bg-blue-50 shadow-[inset_0_0_0_2px_rgba(59,130,246,0.25)] hover:bg-blue-50'
                      : getDeliveryHighlightClass(item.order.predictedDeliveryDate)}
                  >
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="text-sm font-medium text-blue-600">{item.order.orderNumber}</div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="text-sm text-gray-900">{item.customer?.name}</div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`px-2 py-1 inline-flex text-xs leading-5 font-semibold rounded-full ${getStatusColor(item.order.status)}`}>
                        {t(`orders.statuses.${item.order.status}`)}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">{formatCurrency(item.order.totalAmount, locale)}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">
                      {item.order.predictedDeliveryDate ? formatDate(item.order.predictedDeliveryDate, locale) : 'Not set'}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">
                      <span className={`rounded-full px-2 py-1 text-xs font-semibold ${item.order.paymentMethod === 'partial' ? 'bg-amber-100 text-amber-800' : item.order.paymentMethod === 'cash' && item.order.paymentSubType === 'pay_on_delivery' ? 'bg-slate-100 text-slate-700' : 'bg-emerald-100 text-emerald-800'}`}>
                        {getPaymentStatusLabel(item.order)}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatDate(item.order.createdAt, locale)}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => openOrderDetails(item.order.id)}
                          className="rounded border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700 hover:bg-blue-100"
                        >
                          Details
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (item.order.status === 'completed') return;
                            setAssignmentDialogOrderId(item.order.id);
                          }}
                          disabled={updatingId === item.order.id || item.order.status === 'completed'}
                          title={item.order.status === 'completed' ? 'لا يمكن تعيين عامل لطلب مكتمل' : undefined}
                          className="rounded border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700 hover:bg-blue-100 disabled:cursor-not-allowed disabled:border-gray-300 disabled:bg-gray-100 disabled:text-gray-400"
                        >
                          تعيين عامل لهذا الطلب
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-4">
          <h2 className="text-lg font-semibold text-gray-800">Worker orders</h2>
          {Object.entries(workerGroups).length === 0 ? (
            <div className="text-sm text-gray-500">No active worker assignments yet.</div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {Object.entries(workerGroups).map(([workerLabel, items]) => (
                <div key={workerLabel} className="rounded-lg border border-gray-200 p-3">
                  <div className="mb-2 font-medium text-gray-800">{workerLabel}</div>
                  <div className="space-y-2">
                    {items.map((item) => (
                      <div key={item.order.id} className="flex items-center justify-between rounded bg-gray-50 px-3 py-2 text-sm">
                        <div className="flex min-w-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openOrderDetails(item.order.id)}
                            className="truncate font-medium text-blue-600 hover:text-blue-700 hover:underline"
                          >
                            {item.order.orderNumber}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleLocateOrder(item.order.id, item.order.status)}
                            title={t('orders.workerOrders.goToOrder')}
                            aria-label={t('orders.workerOrders.goToOrder')}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-gray-500 transition hover:bg-blue-50 hover:text-blue-700"
                          >
                            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                              <circle cx="12" cy="12" r="7"></circle>
                              <circle cx="12" cy="12" r="2"></circle>
                              <path d="M12 3V1"></path>
                              <path d="M12 23v-2"></path>
                              <path d="M3 12H1"></path>
                              <path d="M23 12h-2"></path>
                            </svg>
                          </button>
                        </div>
                        <span className={`rounded-full px-2 py-1 text-xs font-semibold ${getStatusColor(item.order.status)}`}>
                          {t(`orders.statuses.${item.order.status}`)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {assignmentDialogOrderId !== null && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div dir={locale === 'ar' ? 'rtl' : 'ltr'} className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl">
              <div className="flex items-start justify-between border-b border-gray-200 px-6 py-4">
                <div>
                  <h2 className="text-xl font-semibold text-gray-900">تعيين عامل لهذا الطلب</h2>
                  <p className="mt-1 text-sm text-gray-500">
                    {assignmentTargetOrder?.order?.orderNumber || 'Order'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAssignmentDialogOrderId(null);
                    setAssignmentSearch('');
                    setAssignmentDepartment('all');
                  }}
                  className="rounded-full p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-700"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-4 px-6 py-5">
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700">البحث عن عامل</label>
                  <input
                    type="text"
                    value={assignmentSearch}
                    onChange={(e) => setAssignmentSearch(e.target.value)}
                    placeholder="اكتب اسم العامل..."
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-right text-gray-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                  />
                </div>

                <div className="max-w-xs">
                  <label className="mb-2 block text-sm font-medium text-gray-700">القسم</label>
                  <select
                    value={assignmentDepartment}
                    onChange={(e) => setAssignmentDepartment(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-right"
                  >
                    <option value="all">الكل</option>
                    {assignmentDepartmentOptions.map((role) => (
                      <option key={role} value={role}>{role}</option>
                    ))}
                  </select>
                </div>

                <div className="overflow-hidden rounded-xl border border-gray-200">
                  <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-4 py-3 text-right text-xs font-medium uppercase text-gray-500">العامل</th>
                        <th className="px-4 py-3 text-right text-xs font-medium uppercase text-gray-500">القسم / التخصص</th>
                        <th className="px-4 py-3 text-right text-xs font-medium uppercase text-gray-500">الإجراء</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white">
                      {filteredAssignmentWorkers.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="px-4 py-6 text-center text-sm text-gray-500">
                            لا توجد عمال مطابقة للبحث
                          </td>
                        </tr>
                      ) : (
                        filteredAssignmentWorkers.map((worker) => {
                          const isAssigned = assignedWorkerIdsForPopup.has(worker.id);
                          const isPending = assignmentPendingWorkerId === worker.id;

                          return (
                            <tr key={worker.id}>
                              <td className="px-4 py-3 text-right text-sm font-medium text-gray-900">{worker.name}</td>
                              <td className="px-4 py-3 text-right text-sm text-gray-600">{worker.role || 'عام'}</td>
                              <td className="px-4 py-3 text-right">
                                {isAssigned ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-xs font-medium text-green-700">
                                    <span aria-hidden="true">✓</span>
                                    العامل معين بالفعل
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleAssignWorkers(assignmentDialogOrderId, worker.id)}
                                    disabled={isPending || assignmentPendingWorkerId !== null}
                                    className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-300"
                                  >
                                    {isPending ? 'جارٍ ...' : 'تعيين'}
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {selectedOrderId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div dir={locale === 'ar' ? 'rtl' : 'ltr'} className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl">
              <div className="flex items-start justify-between border-b border-gray-200 px-6 py-4">
                <div>
                  <h2 className="text-xl font-semibold text-gray-900">
                    <span dir="ltr" className="inline-block">{selectedOrderDetails?.order?.orderNumber || t('orders.details.orderDetails')}</span>
                  </h2>
                  <p className="mt-1 text-sm text-gray-500">{t('orders.details.subtitle')}</p>
                </div>
                <button
                  type="button"
                  onClick={closeOrderDetails}
                  className="rounded-full p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-700"
                >
                  ✕
                </button>
              </div>

              <div className={`max-h-[75vh] overflow-y-auto px-6 py-5 ${locale === 'ar' ? 'text-right' : ''}`}>
                {isDetailsLoading ? (
                  <div className="py-10 text-center text-sm text-gray-500">{locale === 'ar' ? 'جاري تحميل تفاصيل الطلب...' : 'Loading order details...'}</div>
                ) : detailsError ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{detailsError}</div>
                ) : selectedOrderDetails ? (
                  <div className="space-y-6">
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
                        <div className="text-sm font-medium text-gray-500">{t('orders.details.customer')}</div>
                        <div className="mt-2 text-lg font-semibold text-gray-900">{selectedOrderDetails.customer?.name || t('orders.details.unknownCustomer')}</div>
                        <div dir="ltr" className="mt-1 inline-block text-sm text-gray-600">{selectedOrderDetails.customer?.phone || t('orders.details.noPhoneProvided')}</div>
                      </div>
                      <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
                        <div className="text-sm font-medium text-gray-500">{t('orders.details.status')}</div>
                        <div className="mt-2 flex items-center gap-2">
                          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${getStatusColor(selectedOrderDetails.order?.status)}`}>
                            {t(`orders.statuses.${selectedOrderDetails.order?.status}`)}
                          </span>
                          <span className="text-sm text-gray-500">{formatDate(selectedOrderDetails.order?.createdAt, locale)}</span>
                        </div>
                        <div className="mt-3 text-sm text-gray-700">
                          <div className="font-medium">{t('orders.details.predictedDelivery')}</div>
                          <div className="mt-1 text-gray-600">{selectedOrderDetails.order?.predictedDeliveryDate ? formatDate(selectedOrderDetails.order.predictedDeliveryDate, locale) : t('orders.details.notSet')}</div>
                        </div>
                        {selectedOrderDetails.order?.status === 'processing' && (
                          <div className="mt-4 flex justify-end">
                            <button
                              type="button"
                              onClick={handleMarkReadyForDelivery}
                              disabled={isReadyForDeliveryLoading || updatingId === selectedOrderId}
                              className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-300"
                            >
                              {isReadyForDeliveryLoading ? 'جارٍ ...' : 'جاهز للتسليم'}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="rounded-xl border border-gray-200 p-4">
                        <div className="text-sm font-medium text-gray-500">{t('orders.details.delivery')}</div>
                        <div className="mt-2 text-sm text-gray-800">
                          <div className="font-medium">{selectedOrderDetails.order?.deliveryMethod === 'delivery' ? t('orders.deliveryMethods.delivery') : t('orders.deliveryMethods.pickup')}</div>
                          <div className="mt-1 text-gray-600">{selectedOrderDetails.order?.deliveryAddress || t('orders.details.notSet')}</div>
                        </div>
                      </div>
                      <div className="rounded-xl border border-gray-200 p-4">
                        <div className="text-sm font-medium text-gray-500">{t('orders.details.workers')}</div>
                        <div className="mt-2 text-sm text-gray-800">
                          {selectedOrderDetails.assignments?.length ? (
                            <ul className="space-y-2">
                              {selectedOrderDetails.assignments.map((assignment: any, index: number) => (
                                <li key={`${assignment?.id ?? 'assignment'}-${index}`} className="rounded bg-gray-50 px-2 py-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium">{assignment.worker?.name || 'Worker'}</span>
                                    <span className="rounded bg-blue-100 px-2 py-0.5 text-[10px] uppercase text-blue-700">{assignment.stage || 'general'}</span>
                                  </div>
                                  <div className="mt-1 text-xs text-gray-500">
                                    {assignment.status === 'assigned' ? 'Active' : 'Completed'}
                                  </div>
                                  {assignment.status === 'assigned' && (
                                    <button
                                      type="button"
                                      onClick={() => completeAssignment(selectedOrderId, assignment.id, assignment.workerId, assignment.stage)}
                                      className="mt-2 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                                    >
                                      Mark complete
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div className="text-gray-500">{t('orders.details.noWorkersAssigned')}</div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-gray-200 p-4">
                      <div className="mb-3 flex items-center justify-between">
                        <h3 className="text-lg font-semibold text-gray-900">{t('orders.details.items')}</h3>
                        <div className="text-sm text-gray-500">{t('orders.details.itemCount')}: {selectedOrderDetails.items?.length || 0}</div>
                      </div>
                      <div className="space-y-3">
                        {selectedOrderDetails.items?.map((entry: any, index: number) => (
                          <div key={entry.orderItem?.id || index} className="flex flex-col rounded-lg border border-gray-200 bg-gray-50 p-3 md:flex-row md:items-center md:justify-between">
                            <div>
                              <div className="font-medium text-gray-900">{getLocalizedCatalogName(entry.service?.nameEn, entry.service?.nameAr, t('orderItems.service'), serviceNameArabicMap)}</div>
                              <div className="text-sm text-gray-600">{getLocalizedCatalogName(entry.item?.nameEn, entry.item?.nameAr, t('orderItems.item'), itemNameArabicMap)}</div>
                            </div>
                            <div className="mt-2 text-sm text-gray-600 md:mt-0">
                              <span className="font-medium text-gray-900">{t('orders.details.quantity')}: {entry.orderItem?.quantity || 0}</span>
                              <span className="mx-2">•</span>
                              <span>{formatCurrency(entry.orderItem?.unitPrice || 0, locale)}</span>
                              <span className="mx-2">•</span>
                              <span className="font-semibold text-gray-900">{formatCurrency(entry.orderItem?.totalPrice || 0, locale)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="rounded-xl border border-gray-200 p-4">
                        <div className="text-sm font-medium text-gray-500">{t('orders.details.notes')}</div>
                        <div className="mt-3">
                          <textarea
                            value={orderNoteDraft}
                            onChange={(event) => {
                              setOrderNoteDraft(event.target.value);
                              if (showNoteSuccess) {
                                setShowNoteSuccess(false);
                              }
                            }}
                            rows={7}
                            placeholder="اكتب ملاحظة لهذا الطلب..."
                            className="w-full resize-none rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                          />
                          {hasUnsavedNoteChanges && !isSavingNote && (
                            <button
                              type="button"
                              onClick={saveOrderNote}
                              className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700"
                            >
                              حفظ الملاحظة
                            </button>
                          )}
                          {showNoteSuccess && (
                            <div
                              className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-emerald-600 transition-all duration-300 ease-out"
                              style={{
                                opacity: showNoteSuccess ? 1 : 0,
                                transform: showNoteSuccess ? 'scale(1)' : 'scale(0.95)',
                              }}
                            >
                              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-base font-bold leading-none">
                                ✓
                              </span>
                              <span>تم حفظ ملاحظتك</span>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="rounded-xl border border-gray-200 p-4">
                        <div className="text-sm font-medium text-gray-500">{t('orders.details.financialSummary')}</div>
                        <div className="mt-3 space-y-2 text-sm text-gray-700">
                          <div className="flex justify-between"><span>{t('orders.details.payment')}</span><span>{getModalPaymentStatusLabel(selectedOrderDetails.order || {})}</span></div>
                          <div className="flex justify-between"><span>{t('orders.details.method')}</span><span>{getModalPaymentMethodLabel(selectedOrderDetails.order || {})}</span></div>
                          {selectedOrderDetails.order?.paymentMethod === 'cash' && (
                            <div className="flex justify-between"><span>{t('orders.details.cashOption')}</span><span>{getModalCashOptionLabel(selectedOrderDetails.order || {})}</span></div>
                          )}
                          {selectedOrderDetails.order?.paymentMethod === 'partial' && (
                            <div className="flex justify-between"><span>{t('orders.details.downPayment')}</span><span>{formatCurrency(selectedOrderDetails.order?.downPaymentAmount || 0, locale)}</span></div>
                          )}
                          <div className="flex justify-between"><span>{t('orders.details.subtotal')}</span><span>{formatCurrency(selectedOrderDetails.order?.totalAmount || 0, locale)}</span></div>
                          <div className="flex justify-between"><span>{t('orders.details.discount')}</span><span>- {formatCurrency(selectedOrderDetails.order?.discountAmount || 0, locale)}</span></div>
                          <div className="flex justify-between"><span>{t('orders.details.deliveryFee')}</span><span>{formatCurrency(selectedOrderDetails.order?.deliveryFee || 0, locale)}</span></div>
                          <div className="flex justify-between border-t pt-2 font-semibold text-gray-900"><span>{t('orders.details.total')}</span><span>{formatCurrency(selectedOrderDetails.order?.totalAmount || 0, locale)}</span></div>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
