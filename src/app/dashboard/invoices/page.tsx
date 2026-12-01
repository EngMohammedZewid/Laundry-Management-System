'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useEffect, useState } from 'react';

const INVOICE_PAYMENT_METHODS = [
  { value: 'cash', labelAr: 'نقدي', labelEn: 'Cash' },
  { value: 'card', labelAr: 'بطاقة', labelEn: 'Card' },
  { value: 'transfer', labelAr: 'تحويل', labelEn: 'Transfer' },
  { value: 'other', labelAr: 'أخرى', labelEn: 'Other' },
];

interface InvoiceListRow {
  invoice: any;
  customer: any;
  order: any;
  createdBy: any;
  itemsCount: number;
}

interface InvoiceDetail {
  invoice: any;
  customer: any;
  order: any;
  createdBy: any;
  items: any[];
  payments: any[];
}

export default function InvoicesPage() {
  const { t, locale } = useLocale();
  const { user } = useAuth();
  const [invoices, setInvoices] = useState<InvoiceListRow[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isDetailsLoading, setIsDetailsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<any | null>(null);
  const [editForm, setEditForm] = useState({ unitPrice: '', quantity: '' });
  const [saving, setSaving] = useState(false);
  const [customerNameSearch, setCustomerNameSearch] = useState('');
  const [deliveryTarget, setDeliveryTarget] = useState<InvoiceListRow | null>(null);
  const [isCollectPaymentOpen, setIsCollectPaymentOpen] = useState(false);
  const [isDeliveryConfirmOpen, setIsDeliveryConfirmOpen] = useState(false);
  const [isActionRunning, setIsActionRunning] = useState(false);
  const [paymentForm, setPaymentForm] = useState({ amount: '', paymentMethod: 'cash', notes: '' });

  const normalizedCustomerNameSearch = customerNameSearch.trim().toLowerCase();
  const filteredInvoices = invoices.filter((row) => {
    if (!normalizedCustomerNameSearch) return true;
    const customerName = String(row.customer?.name || '').trim().toLowerCase();
    return customerName.includes(normalizedCustomerNameSearch);
  });

  useEffect(() => {
    fetchInvoices();
  }, []);

  const fetchInvoices = async () => {
    try {
      setIsLoading(true);
      const response = await fetch('/api/invoices');
      if (!response.ok) {
        const data = await response.json().catch(() => ({ error: 'Failed to load invoices' }));
        throw new Error(data.error || 'Failed to load invoices');
      }

      const data = await response.json();
      setInvoices(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load invoices');
    } finally {
      setIsLoading(false);
    }
  };

  const openInvoice = async (invoiceId: number) => {
    try {
      setIsDetailsLoading(true);
      setSelectedInvoice(null);
      const response = await fetch(`/api/invoices/${invoiceId}`);
      if (!response.ok) {
        const data = await response.json().catch(() => ({ error: 'Failed to load invoice' }));
        throw new Error(data.error || 'Failed to load invoice');
      }

      const data = await response.json();
      setSelectedInvoice(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load invoice');
    } finally {
      setIsDetailsLoading(false);
    }
  };

  const updateInvoiceInList = (updatedInvoice: any, updatedOrder?: any) => {
    setInvoices((current) =>
      current.map((row) =>
        row.invoice.id === updatedInvoice.id
          ? {
              ...row,
              invoice: updatedInvoice,
              order: updatedOrder ? { ...row.order, ...updatedOrder } : row.order,
            }
          : row
      )
    );
  };

  const refreshInvoiceSnapshot = async (invoiceId: number) => {
    const response = await fetch(`/api/invoices/${invoiceId}`);
    if (!response.ok) {
      const data = await response.json().catch(() => ({ error: 'Failed to refresh invoice state' }));
      throw new Error(data.error || 'Failed to refresh invoice state');
    }

    const latest = await response.json();
    updateInvoiceInList(latest.invoice, latest.order);
    setSelectedInvoice((current) => (current && current.invoice.id === latest.invoice.id ? latest : current));
    return latest;
  };

  const isEligibleForDelivery = (row: InvoiceListRow) => {
    const canDeliver = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'cashier';
    return canDeliver && row.order?.status === 'completed' && !row.order?.deliveredAt;
  };

  const startDeliveryFlow = async (row: InvoiceListRow) => {
    try {
      setError(null);
      setIsActionRunning(true);
      const latest = await refreshInvoiceSnapshot(row.invoice.id);

      if (latest.order?.status === 'delivered' || latest.order?.deliveredAt) {
        setError(locale === 'ar' ? 'تم تسليم هذا الطلب مسبقاً' : 'This order has already been delivered.');
        return;
      }

      if (latest.order?.status !== 'completed') {
        setError(locale === 'ar' ? 'لا يمكن التسليم إلا بعد اكتمال تجهيز الطلب' : 'Order can only be delivered after completion.');
        return;
      }

      setDeliveryTarget({
        invoice: latest.invoice,
        customer: latest.customer,
        order: latest.order,
        createdBy: latest.createdBy,
        itemsCount: latest.items?.length || row.itemsCount,
      });

      const latestBalance = Number(latest.invoice?.balanceDue || 0);
      if (latestBalance > 0) {
        setPaymentForm({ amount: latestBalance.toFixed(2), paymentMethod: 'cash', notes: '' });
        setError(`${locale === 'ar' ? 'لا يمكن تسليم الطلب قبل تحصيل المبلغ المتبقي' : 'Cannot deliver order before collecting remaining balance'} (${formatCurrency(latestBalance, locale)})`);
        setIsCollectPaymentOpen(true);
        return;
      }

      setIsDeliveryConfirmOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start delivery flow');
    } finally {
      setIsActionRunning(false);
    }
  };

  const submitRemainingPayment = async () => {
    if (!deliveryTarget) return;

    try {
      setError(null);
      setIsActionRunning(true);

      const paymentResponse = await fetch(`/api/invoices/${deliveryTarget.invoice.id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'payment',
          amount: paymentForm.amount,
          paymentMethod: paymentForm.paymentMethod,
          notes: paymentForm.notes || null,
          idempotencyKey: crypto.randomUUID(),
        }),
      });

      if (!paymentResponse.ok) {
        const data = await paymentResponse.json().catch(() => ({ error: 'Failed to collect invoice payment' }));
        throw new Error(data.error || 'Failed to collect invoice payment');
      }

      const paymentResult = await paymentResponse.json();
      if (paymentResult?.invoice) {
        updateInvoiceInList(paymentResult.invoice);
      }

      const latest = await refreshInvoiceSnapshot(deliveryTarget.invoice.id);
      const latestBalance = Number(latest.invoice?.balanceDue || 0);
      if (latestBalance > 0) {
        setPaymentForm((current) => ({ ...current, amount: latestBalance.toFixed(2) }));
        throw new Error(locale === 'ar' ? 'ما زال هناك مبلغ متبقي على الفاتورة' : 'There is still a remaining invoice balance.');
      }

      setDeliveryTarget((current) =>
        current
          ? {
              ...current,
              invoice: latest.invoice,
              order: latest.order,
            }
          : current
      );
      setIsCollectPaymentOpen(false);
      setIsDeliveryConfirmOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to collect invoice payment');
    } finally {
      setIsActionRunning(false);
    }
  };

  const confirmDelivery = async () => {
    if (!deliveryTarget) return;

    try {
      setError(null);
      setIsActionRunning(true);

      const latestBeforeDeliver = await refreshInvoiceSnapshot(deliveryTarget.invoice.id);
      const latestBalance = Number(latestBeforeDeliver.invoice?.balanceDue || 0);
      if (latestBeforeDeliver.order?.status !== 'completed') {
        throw new Error(locale === 'ar' ? 'لا يمكن التسليم إلا بعد اكتمال تجهيز الطلب' : 'Order can only be delivered after completion.');
      }
      if (latestBeforeDeliver.order?.status === 'delivered' || latestBeforeDeliver.order?.deliveredAt) {
        throw new Error(locale === 'ar' ? 'تم تسليم هذا الطلب مسبقاً' : 'This order has already been delivered.');
      }
      if (latestBalance > 0) {
        setPaymentForm((current) => ({ ...current, amount: latestBalance.toFixed(2) }));
        setIsDeliveryConfirmOpen(false);
        setIsCollectPaymentOpen(true);
        throw new Error(locale === 'ar' ? 'لا يمكن تسليم الطلب قبل تحصيل المبلغ المتبقي' : 'Cannot deliver order before collecting remaining balance.');
      }

      const deliverResponse = await fetch(`/api/invoices/${deliveryTarget.invoice.id}/deliver`, {
        method: 'POST',
        headers: { 'Accept-Language': locale },
      });

      if (!deliverResponse.ok) {
        const data = await deliverResponse.json().catch(() => ({ error: 'Failed to deliver order' }));
        throw new Error(data.error || 'Failed to deliver order');
      }

      setIsDeliveryConfirmOpen(false);
      setIsCollectPaymentOpen(false);
      setDeliveryTarget(null);
      await fetchInvoices();

      if (selectedInvoice) {
        await openInvoice(selectedInvoice.invoice.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to deliver order');
    } finally {
      setIsActionRunning(false);
    }
  };

  const openEditItem = (item: any) => {
    setEditingItem(item);
    setEditForm({
      unitPrice: String(item.unitPrice ?? ''),
      quantity: String(item.quantity ?? ''),
    });
  };

  const closeEditItem = () => {
    setEditingItem(null);
    setEditForm({ unitPrice: '', quantity: '' });
  };

  const saveInvoiceItem = async () => {
    if (!selectedInvoice || !editingItem) return;

    try {
      setSaving(true);
      const response = await fetch(`/api/invoices/${selectedInvoice.invoice.id}/items/${editingItem.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          unitPrice: editForm.unitPrice,
          quantity: editForm.quantity,
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({ error: 'Failed to update invoice item' }));
        throw new Error(data.error || 'Failed to update invoice item');
      }

      const data = await response.json();
      setSelectedInvoice((current) => {
        if (!current) return current;
        const updatedItems = current.items.map((item) =>
            item.invoiceItem.id === data.updatedItem.id ? { ...item, invoiceItem: data.updatedItem } : item
        );
        return {
          ...current,
          invoice: data.updatedInvoice,
          items: updatedItems,
        };
      });
      setInvoices((current) =>
        current.map((row) =>
          row.invoice.id === data.updatedInvoice.id
            ? { ...row, invoice: data.updatedInvoice }
            : row
        )
      );
      closeEditItem();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update invoice item');
    } finally {
      setSaving(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <h1 className="text-2xl font-bold text-gray-800">{t('invoices.title')}</h1>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="bg-white rounded-lg shadow-sm overflow-hidden">
          <div className="border-b border-gray-200 px-6 py-4">
            <label htmlFor="customer-name-search" className="mb-2 block text-sm font-medium text-gray-700">
              {locale === 'en' ? 'Search by customer name' : 'البحث باسم العميل'}
            </label>
            <input
              id="customer-name-search"
              type="text"
              value={customerNameSearch}
              onChange={(e) => setCustomerNameSearch(e.target.value)}
              placeholder={locale === 'en' ? 'Type customer name...' : 'اكتب اسم العميل...'}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {isLoading ? (
            <div className="text-center py-12 text-gray-500">{t('common.loading')}</div>
          ) : invoices.length === 0 ? (
            <div className="text-center py-12 text-gray-500">
              {locale === 'en' ? 'No invoices found' : 'لا توجد فواتير'}
            </div>
          ) : filteredInvoices.length === 0 ? (
            <div className="text-center py-12 text-gray-500">
              {locale === 'en' ? 'No invoices match this customer name' : 'لا توجد فواتير مطابقة لاسم العميل'}
            </div>
          ) : (
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('invoices.invoiceNumber')}</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('invoices.customer')}</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('invoices.totalAmount')}</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('invoices.paidAmount')}</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('invoices.balanceDue')}</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('invoices.paymentStatus')}</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('common.date')}</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {filteredInvoices.map((row) => (
                  <tr key={row.invoice.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{row.invoice.invoiceNumber}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{row.customer?.name || '-'}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{formatCurrency(row.invoice.totalAmount, locale)}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{formatCurrency(row.invoice.paidAmount, locale)}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{formatCurrency(row.invoice.balanceDue, locale)}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{row.invoice.paymentStatus}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{formatDate(row.invoice.createdAt, locale)}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                      <div className="flex items-center gap-4">
                        <button
                          type="button"
                          onClick={() => openInvoice(row.invoice.id)}
                          className="text-blue-600 hover:text-blue-900"
                        >
                          {locale === 'en' ? 'View' : 'عرض'}
                        </button>
                        {isEligibleForDelivery(row) ? (
                          <button
                            type="button"
                            onClick={() => startDeliveryFlow(row)}
                            disabled={isActionRunning}
                            className="text-amber-700 hover:text-amber-900 disabled:cursor-not-allowed disabled:text-amber-300"
                          >
                            {locale === 'en' ? 'Deliver Order' : 'تسليم الأوردر'}
                          </button>
                        ) : row.order?.status === 'delivered' || row.order?.deliveredAt ? (
                          <span className="text-xs font-semibold text-emerald-700">
                            {locale === 'en' ? 'Already delivered' : 'تم التسليم'}
                          </span>
                        ) : null}
                        {user?.role === 'admin' && (
                          <button
                            type="button"
                            onClick={() => openInvoice(row.invoice.id)}
                            className="text-emerald-600 hover:text-emerald-900"
                          >
                            {locale === 'en' ? 'Edit Items' : 'تعديل البنود'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-white rounded-lg shadow-sm p-6">
          <h2 className="text-lg font-semibold text-gray-800 mb-4">
            {locale === 'en' ? 'Invoice Details' : 'تفاصيل الفاتورة'}
          </h2>
          {isDetailsLoading ? (
            <div className="text-gray-500">{t('common.loading')}</div>
          ) : selectedInvoice ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                <div>
                  <p className="text-gray-500">{t('invoices.invoiceNumber')}</p>
                  <p className="font-semibold text-gray-900">{selectedInvoice.invoice.invoiceNumber}</p>
                </div>
                <div>
                  <p className="text-gray-500">{t('invoices.customer')}</p>
                  <p className="font-semibold text-gray-900">{selectedInvoice.customer?.name || '-'}</p>
                </div>
                <div>
                  <p className="text-gray-500">{t('invoices.paymentStatus')}</p>
                  <p className="font-semibold text-gray-900">{selectedInvoice.invoice.paymentStatus}</p>
                </div>
              </div>

              <div className="overflow-hidden rounded-lg border border-gray-200">
                <table className="w-full">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('orderItems.service')}</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('orderItems.item')}</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('orderItems.quantity')}</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('orderItems.unitPrice')}</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('orderItems.totalPrice')}</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">{t('common.actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white">
                    {selectedInvoice.items.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-sm text-gray-500">
                          {locale === 'en' ? 'No invoice items found' : 'لا توجد بنود في الفاتورة'}
                        </td>
                      </tr>
                    ) : (
                      selectedInvoice.items.map((item) => (
                        <tr key={item.invoiceItem.id} className="hover:bg-gray-50">
                          <td className="px-4 py-3 text-sm text-gray-800">{item.service?.nameEn || item.invoiceItem.descriptionEn}</td>
                          <td className="px-4 py-3 text-sm text-gray-800">{item.item?.nameEn || item.invoiceItem.descriptionAr}</td>
                          <td className="px-4 py-3 text-sm text-gray-800">{item.invoiceItem.quantity}</td>
                          <td className="px-4 py-3 text-sm text-gray-800">{formatCurrency(item.invoiceItem.unitPrice, locale)}</td>
                          <td className="px-4 py-3 text-sm font-semibold text-gray-900">{formatCurrency(item.invoiceItem.totalPrice, locale)}</td>
                          <td className="px-4 py-3 text-sm">
                            {user?.role === 'admin' ? (
                              <button
                                type="button"
                                onClick={() => openEditItem(item.invoiceItem)}
                                className="text-blue-600 hover:text-blue-900"
                              >
                                {t('common.edit')}
                              </button>
                            ) : (
                              <span className="text-gray-400">{t('common.view')}</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="text-gray-500">
              {locale === 'en' ? 'Select an invoice to view its items.' : 'اختر فاتورة لعرض البنود.'}
            </div>
          )}
        </div>

        {editingItem && user?.role === 'admin' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
              <div className="mb-4">
                <h3 className="text-xl font-semibold text-gray-900">
                  {locale === 'en' ? 'Edit Invoice Item' : 'تعديل بند الفاتورة'}
                </h3>
                <p className="mt-1 text-sm text-gray-500">
                  {locale === 'en' ? 'Update only this invoice item override.' : 'قم بتعديل هذا البند فقط داخل الفاتورة.'}
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">{t('orderItems.unitPrice')}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editForm.unitPrice}
                    onChange={(e) => setEditForm({ ...editForm, unitPrice: e.target.value })}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">{t('orderItems.quantity')}</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={editForm.quantity}
                    onChange={(e) => setEditForm({ ...editForm, quantity: e.target.value })}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="mt-6 flex gap-3">
                <button
                  type="button"
                  onClick={saveInvoiceItem}
                  disabled={saving}
                  className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-300"
                >
                  {saving ? (locale === 'en' ? 'Saving...' : 'جاري الحفظ...') : t('common.save')}
                </button>
                <button
                  type="button"
                  onClick={closeEditItem}
                  className="flex-1 rounded-lg bg-gray-200 px-4 py-2 text-gray-800 hover:bg-gray-300"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          </div>
        )}

        {isCollectPaymentOpen && deliveryTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
              <h3 className="text-lg font-semibold text-gray-900">{locale === 'en' ? 'Collect Remaining Payment' : 'تحصيل المبلغ المتبقي'}</h3>
              <p className="mt-2 text-sm text-gray-600">
                {locale === 'en' ? 'Cannot deliver before collecting remaining amount.' : 'لا يمكن تسليم الطلب قبل تحصيل المبلغ المتبقي'}
              </p>
              <p className="mt-1 text-sm font-semibold text-amber-700">
                {locale === 'en' ? 'Remaining:' : 'المتبقي:'} {formatCurrency(deliveryTarget.invoice.balanceDue, locale)}
              </p>

              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">{locale === 'en' ? 'Amount' : 'المبلغ'}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={paymentForm.amount}
                    onChange={(e) => setPaymentForm((current) => ({ ...current, amount: e.target.value }))}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">{locale === 'en' ? 'Payment Method' : 'طريقة الدفع'}</label>
                  <select
                    value={paymentForm.paymentMethod}
                    onChange={(e) => setPaymentForm((current) => ({ ...current, paymentMethod: e.target.value }))}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {INVOICE_PAYMENT_METHODS.map((method) => (
                      <option key={method.value} value={method.value}>
                        {locale === 'en' ? method.labelEn : method.labelAr}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">{locale === 'en' ? 'Notes' : 'ملاحظات'}</label>
                  <textarea
                    value={paymentForm.notes}
                    onChange={(e) => setPaymentForm((current) => ({ ...current, notes: e.target.value }))}
                    rows={3}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="mt-6 flex gap-3">
                <button
                  type="button"
                  onClick={submitRemainingPayment}
                  disabled={isActionRunning}
                  className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-300"
                >
                  {isActionRunning ? (locale === 'en' ? 'Processing...' : 'جاري التحصيل...') : (locale === 'en' ? 'Collect Payment' : 'تحصيل المبلغ')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsCollectPaymentOpen(false);
                    setDeliveryTarget(null);
                  }}
                  className="flex-1 rounded-lg bg-gray-200 px-4 py-2 text-gray-800 hover:bg-gray-300"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          </div>
        )}

        {isDeliveryConfirmOpen && deliveryTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
              <h3 className="text-lg font-semibold text-gray-900">{locale === 'en' ? 'Delivery Confirmation' : 'تأكيد تسليم الطلب'}</h3>
              <p className="mt-3 text-sm text-gray-700">
                {locale === 'en' ? 'Are you sure you want to deliver this order to the customer?' : 'هل أنت متأكد من تسليم الطلب للعميل؟'}
              </p>
              <p className="mt-2 text-sm text-gray-600">
                {locale === 'en' ? 'Order number:' : 'رقم الطلب:'} <span className="font-semibold text-gray-900">{deliveryTarget.order?.orderNumber}</span>
              </p>

              <div className="mt-6 flex gap-3">
                <button
                  type="button"
                  onClick={confirmDelivery}
                  disabled={isActionRunning}
                  className="flex-1 rounded-lg bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-300"
                >
                  {isActionRunning ? (locale === 'en' ? 'Delivering...' : 'جاري التسليم...') : (locale === 'en' ? 'Confirm Delivery' : 'تأكيد التسليم')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsDeliveryConfirmOpen(false);
                    setDeliveryTarget(null);
                  }}
                  className="flex-1 rounded-lg bg-gray-200 px-4 py-2 text-gray-800 hover:bg-gray-300"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
