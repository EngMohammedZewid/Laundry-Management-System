'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/utils';
import { BUSINESS_TIMEZONE } from '@/lib/financial';

type DeliveryTab = 'pickup' | 'delivery';
type PaymentMethod = 'cash' | 'card' | 'transfer' | 'other';

interface ReadyOrder {
  order: {
    id: number;
    orderNumber: string;
    deliveryMethod: DeliveryTab;
    deliveryAddress: string | null;
    predictedDeliveryDate: string | null;
    totalAmount: string;
    completedAt: string | null;
    notes: string | null;
  };
  customer: { id: number; name: string; phone: string | null } | null;
  invoice: { id: number; invoiceNumber: string; totalAmount: string; paidAmount: string; balanceDue: string } | null;
  pieces: number;
  lines: number;
}

interface HandoverResult {
  row: ReadyOrder;
  order: any;
  payment: any | null;
  paidBefore: number;
  items: any[];
}

const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'card', 'transfer', 'other'];

// Today's date in the shop's timezone, as YYYY-MM-DD, to compare with expected delivery dates.
function todayInBusinessTimezone(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE }).format(new Date());
}

export default function DeliveriesPage() {
  const { locale } = useLocale();
  const { user } = useAuth();
  const L = useCallback((ar: string, en: string) => (locale === 'ar' ? ar : en), [locale]);

  const [rows, setRows] = useState<ReadyOrder[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<DeliveryTab>('pickup');

  const [target, setTarget] = useState<ReadyOrder | null>(null);
  const [receivedByName, setReceivedByName] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [result, setResult] = useState<HandoverResult | null>(null);

  const paymentLabels: Record<PaymentMethod, string> = {
    cash: L('نقدي', 'Cash'),
    card: L('بطاقة', 'Card'),
    transfer: L('تحويل', 'Transfer'),
    other: L('أخرى', 'Other'),
  };

  const loadOrders = useCallback(async (query: string) => {
    try {
      setLoadError(null);
      const params = query ? `?search=${encodeURIComponent(query)}` : '';
      const response = await fetch(`/api/deliveries${params}`);
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to load orders');
      }
      setRows(await response.json());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Failed to load orders');
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Search as the user types, without a request per keystroke.
  useEffect(() => {
    const handle = setTimeout(() => loadOrders(search.trim()), 300);
    return () => clearTimeout(handle);
  }, [search, loadOrders]);

  const counts = useMemo(() => ({
    pickup: rows.filter((row) => row.order.deliveryMethod !== 'delivery').length,
    delivery: rows.filter((row) => row.order.deliveryMethod === 'delivery').length,
  }), [rows]);

  const visibleRows = rows.filter((row) => (tab === 'delivery'
    ? row.order.deliveryMethod === 'delivery'
    : row.order.deliveryMethod !== 'delivery'));

  const today = todayInBusinessTimezone();

  const openHandover = (row: ReadyOrder) => {
    setTarget(row);
    setReceivedByName(row.customer?.name || '');
    setDeliveryNotes('');
    setPaymentMethod('cash');
    // One key per dialog: a double click or a retried request can't collect the money twice.
    setIdempotencyKey(crypto.randomUUID());
    setDialogError(null);
    setResult(null);
  };

  const closeDialog = useCallback(() => {
    if (isSubmitting) return;
    const delivered = result !== null;
    setTarget(null);
    setResult(null);
    if (delivered) {
      loadOrders(search.trim());
    }
  }, [isSubmitting, result, loadOrders, search]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeDialog();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, closeDialog]);

  const balanceOf = (row: ReadyOrder) => Number(row.invoice?.balanceDue || 0);

  const confirmHandover = async () => {
    if (!target) return;
    if (!receivedByName.trim()) {
      setDialogError(L('اكتب اسم المستلم', 'Enter the name of the person receiving the order'));
      return;
    }

    const balance = balanceOf(target);
    setIsSubmitting(true);
    setDialogError(null);

    try {
      const response = await fetch(`/api/orders/${target.order.id}/deliver`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept-Language': locale },
        body: JSON.stringify({
          receivedByName: receivedByName.trim(),
          deliveryNotes: deliveryNotes.trim() || null,
          payment: balance > 0 ? { method: paymentMethod, idempotencyKey } : null,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || L('تعذّر تسليم الطلب', 'Failed to deliver the order'));
      }

      // Items for the receipt; the handover already succeeded, so a failure here only hides them.
      const details = await fetch(`/api/orders/${target.order.id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);

      setResult({
        row: target,
        order: data.order,
        payment: data.payment,
        paidBefore: Number(target.invoice?.paidAmount || 0),
        items: details?.items ?? [],
      });
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : L('تعذّر تسليم الطلب', 'Failed to deliver the order'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const dateBadge = (date: string | null) => {
    if (!date) return null;
    if (date < today) {
      return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">{L('متأخر', 'Overdue')}</span>;
    }
    if (date === today) {
      return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{L('اليوم', 'Today')}</span>;
    }
    return null;
  };

  const targetBalance = target ? balanceOf(target) : 0;

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-800">{L('تسليم الطلبات', 'Order handover')}</h1>
            <p className="mt-1 text-sm text-gray-500">
              {L('الطلبات الجاهزة للتسليم للعميل', 'Orders that are ready to hand over to the customer')}
            </p>
          </div>
          <div className="w-full md:w-96">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={L('ابحث برقم الطلب أو اسم العميل أو الموبايل', 'Search by order number, customer or phone')}
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
            />
          </div>
        </div>

        <div className="flex gap-2" role="tablist">
          {(['pickup', 'delivery'] as DeliveryTab[]).map((value) => {
            const isActive = tab === value;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setTab(value)}
                className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
                  isActive ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{value === 'pickup' ? L('🏪 استلام من المحل', '🏪 In-store pickup') : L('🚚 توصيل', '🚚 Delivery')}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs ${isActive ? 'bg-white/20' : 'bg-slate-100 text-slate-600'}`}>
                  {counts[value]}
                </span>
              </button>
            );
          })}
        </div>

        {loadError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{loadError}</div>
        )}

        {isLoading ? (
          <div className="py-16 text-center text-sm text-slate-500">{L('جارٍ التحميل...', 'Loading...')}</div>
        ) : visibleRows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-16 text-center">
            <div className="text-3xl">📭</div>
            <p className="mt-3 text-sm font-medium text-slate-700">
              {search.trim()
                ? L('لا توجد طلبات جاهزة تطابق البحث', 'No ready orders match your search')
                : tab === 'pickup'
                  ? L('لا توجد طلبات جاهزة للاستلام من المحل', 'No orders are waiting for pickup')
                  : L('لا توجد طلبات جاهزة للتوصيل', 'No orders are waiting for delivery')}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {L('الطلب يظهر هنا لما تدوس "جاهز للتسليم" في صفحة الطلبات', 'An order shows up here once it is marked "ready" on the orders page')}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {visibleRows.map((row) => {
              const balance = balanceOf(row);
              return (
                <div key={row.order.id} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-mono text-sm font-semibold text-slate-900">{row.order.orderNumber}</div>
                      <div className="mt-1 text-base font-semibold text-slate-800">{row.customer?.name || '—'}</div>
                      {row.customer?.phone && <div className="text-sm text-slate-500" dir="ltr">{row.customer.phone}</div>}
                    </div>
                    {dateBadge(row.order.predictedDeliveryDate)}
                  </div>

                  <dl className="mt-4 space-y-1.5 text-sm">
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">{L('القطع', 'Pieces')}</dt>
                      <dd className="font-medium text-slate-800">{row.pieces}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">{L('التسليم المتوقع', 'Expected')}</dt>
                      <dd className="font-medium text-slate-800">
                        {row.order.predictedDeliveryDate ? formatDate(row.order.predictedDeliveryDate, locale) : L('غير محدد', 'Not set')}
                      </dd>
                    </div>
                    {row.order.deliveryMethod === 'delivery' && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">{L('العنوان', 'Address')}</dt>
                        <dd className="text-end font-medium text-slate-800">{row.order.deliveryAddress || L('غير محدد', 'Not set')}</dd>
                      </div>
                    )}
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">{L('الإجمالي', 'Total')}</dt>
                      <dd className="font-medium text-slate-800">{formatCurrency(row.invoice?.totalAmount ?? row.order.totalAmount, locale)}</dd>
                    </div>
                  </dl>

                  <div className="mt-4 flex-1" />

                  <div className={`mt-2 rounded-xl px-3 py-2 text-sm font-semibold ${balance > 0 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                    {balance > 0
                      ? `${L('متبقي على العميل', 'Customer owes')}: ${formatCurrency(balance, locale)}`
                      : L('مدفوع بالكامل ✓', 'Fully paid ✓')}
                  </div>

                  <button
                    type="button"
                    onClick={() => openHandover(row)}
                    disabled={!row.invoice}
                    className="mt-3 w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    {row.invoice ? L('تسليم', 'Hand over') : L('لا توجد فاتورة', 'No invoice')}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {target && (
        <div className="handover-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={closeDialog}>
          <div
            role="dialog"
            aria-modal="true"
            className="handover-dialog max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            {!result ? (
              <div className="p-6">
                <h2 className="text-lg font-bold text-slate-900">
                  {L('تسليم الطلب', 'Hand over order')} <span className="font-mono">{target.order.orderNumber}</span>
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {target.customer?.name} · {target.pieces} {L('قطعة', 'pieces')} ·{' '}
                  {target.order.deliveryMethod === 'delivery' ? L('توصيل', 'Delivery') : L('استلام من المحل', 'Pickup')}
                </p>

                {targetBalance > 0 && (
                  <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium text-amber-900">{L('المبلغ المطلوب تحصيله', 'Amount to collect')}</span>
                      <span className="text-xl font-bold text-amber-900">{formatCurrency(targetBalance, locale)}</span>
                    </div>
                    <div className="mt-3 text-xs font-medium text-amber-900">{L('طريقة الدفع', 'Payment method')}</div>
                    <div className="mt-2 grid grid-cols-4 gap-2">
                      {PAYMENT_METHODS.map((method) => (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setPaymentMethod(method)}
                          aria-pressed={paymentMethod === method}
                          className={`rounded-lg border px-2 py-2 text-sm font-medium transition ${
                            paymentMethod === method
                              ? 'border-amber-600 bg-amber-600 text-white'
                              : 'border-amber-200 bg-white text-amber-900 hover:bg-amber-100'
                          }`}
                        >
                          {paymentLabels[method]}
                        </button>
                      ))}
                    </div>
                    {paymentMethod === 'cash' && (
                      <p className="mt-2 text-xs text-amber-800">{L('الدفع النقدي بيتسجل في الخزنة، ولازم تكون فيه جلسة خزنة مفتوحة.', 'Cash is recorded in the cash drawer; a POS session must be open.')}</p>
                    )}
                  </div>
                )}

                <div className="mt-5 space-y-4">
                  <div>
                    <label htmlFor="received-by" className="mb-2 block text-sm font-medium text-slate-700">{L('اسم المستلم', 'Received by')}</label>
                    <input
                      id="received-by"
                      type="text"
                      value={receivedByName}
                      maxLength={150}
                      onChange={(event) => setReceivedByName(event.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />
                    <p className="mt-1 text-xs text-slate-500">{L('غيّره لو حد تاني هو اللي بيستلم بدل العميل', 'Change it if someone else is collecting for the customer')}</p>
                  </div>
                  <div>
                    <label htmlFor="delivery-notes" className="mb-2 block text-sm font-medium text-slate-700">{L('ملاحظة (اختياري)', 'Note (optional)')}</label>
                    <textarea
                      id="delivery-notes"
                      value={deliveryNotes}
                      maxLength={1000}
                      rows={2}
                      onChange={(event) => setDeliveryNotes(event.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />
                  </div>
                </div>

                {dialogError && (
                  <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{dialogError}</div>
                )}

                <div className="mt-6 flex gap-3">
                  <button
                    type="button"
                    onClick={confirmHandover}
                    disabled={isSubmitting}
                    className="flex-1 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-300"
                  >
                    {isSubmitting
                      ? L('جارٍ التسليم...', 'Delivering...')
                      : targetBalance > 0
                        ? `${L('تحصيل', 'Collect')} ${formatCurrency(targetBalance, locale)} ${L('وتسليم', 'and hand over')}`
                        : L('تأكيد التسليم', 'Confirm handover')}
                  </button>
                  <button
                    type="button"
                    onClick={closeDialog}
                    disabled={isSubmitting}
                    className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                  >
                    {L('إلغاء', 'Cancel')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-6">
                <div className="mb-4 flex items-center gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-emerald-800">
                  <span className="text-2xl">✓</span>
                  <span className="font-semibold">{L('تم تسليم الطلب', 'Order delivered')}</span>
                </div>

                <div id="handover-receipt-print-root" className="rounded-xl border border-slate-200 p-5 text-sm">
                  <div className="text-center">
                    <div className="text-lg font-bold text-slate-900">{L('إيصال تسليم', 'Handover receipt')}</div>
                    <div className="mt-1 font-mono text-slate-700">{result.order.orderNumber}</div>
                  </div>

                  <dl className="mt-4 space-y-1.5">
                    <ReceiptRow label={L('رقم الفاتورة', 'Invoice')} value={result.row.invoice?.invoiceNumber || '—'} />
                    <ReceiptRow label={L('العميل', 'Customer')} value={result.row.customer?.name || '—'} />
                    {result.row.customer?.phone && <ReceiptRow label={L('الموبايل', 'Phone')} value={result.row.customer.phone} />}
                    <ReceiptRow label={L('المستلم', 'Received by')} value={result.order.receivedByName || '—'} />
                    <ReceiptRow
                      label={L('طريقة التسليم', 'Method')}
                      value={result.order.deliveryMethod === 'delivery' ? L('توصيل', 'Delivery') : L('استلام من المحل', 'Pickup')}
                    />
                    {result.order.deliveryMethod === 'delivery' && result.order.deliveryAddress && (
                      <ReceiptRow label={L('العنوان', 'Address')} value={result.order.deliveryAddress} />
                    )}
                    <ReceiptRow label={L('وقت التسليم', 'Delivered at')} value={formatDateTime(result.order.deliveredAt, locale)} />
                    <ReceiptRow label={L('سلّمه', 'Handed over by')} value={user?.fullName || '—'} />
                    {result.order.deliveryNotes && <ReceiptRow label={L('ملاحظة', 'Note')} value={result.order.deliveryNotes} />}
                  </dl>

                  {result.items.length > 0 && (
                    <table className="mt-4 w-full border-t border-slate-200 text-start">
                      <tbody>
                        {result.items.map((entry: any) => (
                          <tr key={entry.orderItem.id} className="border-b border-slate-100">
                            <td className="py-1.5 text-slate-700">
                              {locale === 'ar' ? entry.service?.nameAr : entry.service?.nameEn} - {locale === 'ar' ? entry.item?.nameAr : entry.item?.nameEn}
                            </td>
                            <td className="py-1.5 text-center text-slate-700">× {entry.orderItem.quantity}</td>
                            <td className="py-1.5 text-end text-slate-700">{formatCurrency(entry.orderItem.totalPrice, locale)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  <dl className="mt-4 space-y-1.5 border-t border-slate-200 pt-3">
                    <ReceiptRow label={L('الإجمالي', 'Total')} value={formatCurrency(result.row.invoice?.totalAmount ?? 0, locale)} />
                    <ReceiptRow label={L('مدفوع قبل التسليم', 'Paid before handover')} value={formatCurrency(result.paidBefore, locale)} />
                    {result.payment && (
                      <ReceiptRow
                        label={`${L('حُصّل عند التسليم', 'Collected at handover')} (${paymentLabels[result.payment.paymentMethod as PaymentMethod] ?? result.payment.paymentMethod})`}
                        value={formatCurrency(result.payment.amount, locale)}
                      />
                    )}
                    <ReceiptRow label={L('المتبقي', 'Remaining')} value={formatCurrency(0, locale)} strong />
                  </dl>
                </div>

                <div className="mt-6 flex gap-3">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="flex-1 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
                  >
                    {L('🖨 طباعة الإيصال', '🖨 Print receipt')}
                  </button>
                  <button
                    type="button"
                    onClick={closeDialog}
                    className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                  >
                    {L('إغلاق', 'Close')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #handover-receipt-print-root,
          #handover-receipt-print-root * {
            visibility: visible;
          }
          #handover-receipt-print-root {
            position: absolute;
            inset: 0;
            border: none;
            background: #fff;
          }
        }
      `}</style>
    </DashboardLayout>
  );
}

function ReceiptRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? 'font-bold text-slate-900' : 'text-slate-700'}`}>
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-end">{value}</dd>
    </div>
  );
}
