'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import DashboardLayout from '@/components/DashboardLayout';
import { useLocale } from '@/contexts/LocaleContext';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import {
  CASH_DENOMINATIONS,
  VARIANCE_MANAGER_THRESHOLD,
  VARIANCE_REASON_THRESHOLD,
  totalCashCount,
  type CloseRequirement,
} from '@/lib/pos-close';
import type { PosSessionReport } from '@/lib/pos-report';

interface PosSession {
  id: number;
  sessionNumber: string;
  userId: number;
  openingBalance: string;
  closingBalance: string | null;
  expectedBalance: string | null;
  variance: string | null;
  varianceReason?: string | null;
  isOpen: boolean;
  openedAt: string;
  closedAt: string | null;
  isStale?: boolean;
  canClose?: boolean;
  openedBy?: { id: number; fullName: string; username: string } | null;
}

interface PosTransaction {
  id: number;
  transactionType: string;
  amount: string;
  description: string | null;
  reference?: string | null;
  createdBy?: { id: number; fullName: string; username: string } | null;
  createdAt: string;
}

interface ClosePreview {
  counted: string;
  expected: string;
  variance: string;
  requirement: CloseRequirement;
  allowed: boolean;
  summary: { sales: string; cashIn: string; cashOut: string; refunds: string; expected: string };
}

interface SessionReportResponse {
  kind: 'X' | 'Z';
  session: {
    id: number;
    sessionNumber: string;
    isOpen: boolean;
    openedAt: string;
    closedAt: string | null;
    openedBy: { fullName: string } | null;
    closedBy: { fullName: string | null } | null;
  };
  report: PosSessionReport;
}

const TYPE_BADGES: Record<string, string> = {
  sale: 'bg-emerald-50 text-emerald-700',
  refund: 'bg-red-50 text-red-700',
  cash_out: 'bg-amber-50 text-amber-800',
  cash_in: 'bg-sky-50 text-sky-700',
  opening: 'bg-slate-100 text-slate-700',
  closing: 'bg-slate-100 text-slate-700',
};

const emptyCounts = () => Object.fromEntries(CASH_DENOMINATIONS.map((d) => [String(d), ''])) as Record<string, string>;

export default function POSPage() {
  const { t, locale } = useLocale();
  const L = useCallback((ar: string, en: string) => (locale === 'ar' ? ar : en), [locale]);
  const money = (value: string | number | null | undefined) => formatCurrency(value ?? 0, locale);
  const headers = { 'Content-Type': 'application/json', 'Accept-Language': locale };

  const [session, setSession] = useState<PosSession | null>(null);
  const [transactions, setTransactions] = useState<PosTransaction[]>([]);
  const [report, setReport] = useState<PosSessionReport | null>(null);
  const [canSeeExpected, setCanSeeExpected] = useState(false);
  const [lastClosingBalance, setLastClosingBalance] = useState<string | null>(null);
  const [history, setHistory] = useState<PosSession[]>([]);
  const [openingBalance, setOpeningBalance] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Closing wizard: 'count' (blind) then 'review' (compare with expected).
  const [closeStep, setCloseStep] = useState<'count' | 'review' | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>(emptyCounts);
  const [preview, setPreview] = useState<ClosePreview | null>(null);
  const [varianceReason, setVarianceReason] = useState('');
  const [closeError, setCloseError] = useState<string | null>(null);

  const [reportView, setReportView] = useState<SessionReportResponse | null>(null);
  const [isReportLoading, setIsReportLoading] = useState(false);

  const loadSession = useCallback(async () => {
    try {
      const response = await fetch('/api/pos/sessions', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to load POS session');

      setSession(data.session);
      setTransactions(data.transactions || []);
      setReport(data.report || null);
      setCanSeeExpected(!!data.canSeeExpected);
      setLastClosingBalance(data.lastClosingBalance ?? null);
      if (!data.session && data.lastClosingBalance != null) {
        setOpeningBalance((current) => current || String(Number(data.lastClosingBalance)));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load POS session');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const response = await fetch('/api/pos/sessions/history', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to load POS session history');
      setHistory(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load POS session history');
    }
  }, []);

  useEffect(() => {
    // Data loading on mount; the setters run after the fetches resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadSession();
    loadHistory();
  }, [loadSession, loadHistory]);

  const handleOpenSession = async () => {
    try {
      setIsSubmitting(true);
      setError(null);
      const response = await fetch('/api/pos/sessions', {
        method: 'POST',
        headers,
        body: JSON.stringify({ openingBalance: openingBalance.trim() || '0' }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to open POS session');

      setOpeningBalance('');
      await Promise.all([loadSession(), loadHistory()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open POS session');
    } finally {
      setIsSubmitting(false);
    }
  };

  const countTotal = useMemo(() => totalCashCount(counts), [counts]);

  const startClosing = () => {
    setCounts(emptyCounts());
    setPreview(null);
    setVarianceReason('');
    setCloseError(null);
    setCloseStep('count');
  };

  const reviewCount = async () => {
    if (!session) return;
    if (!countTotal) {
      setCloseError(L('عدد كل فئة لازم يكون رقم صحيح.', 'Each count must be a whole number.'));
      return;
    }
    try {
      setIsSubmitting(true);
      setCloseError(null);
      const response = await fetch(`/api/pos/sessions/${session.id}/close/preview`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ cashCount: counts }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setPreview(data);
      setCloseStep('review');
    } catch (err) {
      setCloseError(err instanceof Error ? err.message : 'Failed to check the count');
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmClose = async () => {
    if (!session || !preview) return;
    if (preview.requirement !== 'none' && !varianceReason.trim()) {
      setCloseError(L('اكتب سبب الفرق.', 'Enter a reason for the difference.'));
      return;
    }
    try {
      setIsSubmitting(true);
      setCloseError(null);
      const response = await fetch(`/api/pos/sessions/${session.id}/close`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ cashCount: counts, varianceReason: varianceReason.trim() || null }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);

      const closedId = session.id;
      setCloseStep(null);
      await Promise.all([loadSession(), loadHistory()]);
      await openReport(closedId);
    } catch (err) {
      setCloseError(err instanceof Error ? err.message : 'Failed to close the drawer');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openReport = async (sessionId: number) => {
    try {
      setIsReportLoading(true);
      const response = await fetch(`/api/pos/sessions/${sessionId}/report`, { headers: { 'Accept-Language': locale } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setReportView(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load the report');
    } finally {
      setIsReportLoading(false);
    }
  };

  const typeLabel = (type: string) => t(`pos.transactionTypes.${type}`);
  const expensesAndRefunds = report ? Number(report.cashOut) + Number(report.cashRefunds) + Number(report.nonCash.refunds) : 0;

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-gray-800">{t('pos.title')}</h1>

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        )}

        {isLoading ? (
          <div className="py-12 text-center text-gray-500">{t('common.loading')}</div>
        ) : !session ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
              <h2 className="text-lg font-semibold text-slate-900">{L('الخزنة مقفولة', 'The drawer is closed')}</h2>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {L('الدفع النقدي مش هيشتغل غير لما تفتح الخزنة.', 'Cash payments won’t work until the drawer is opened.')}
            </p>
            <label htmlFor="opening-balance" className="mt-5 block text-sm font-medium text-slate-700">{t('pos.openingBalance')}</label>
            <input
              id="opening-balance"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={openingBalance}
              onChange={(event) => setOpeningBalance(event.target.value)}
              placeholder="0.00"
              className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
            />
            {lastClosingBalance != null && (
              <p className="mt-1 text-xs text-slate-500">
                {L('آخر رصيد اتعدّ عند القفل', 'Last counted closing balance')}: {money(lastClosingBalance)}
              </p>
            )}
            <button
              type="button"
              onClick={handleOpenSession}
              disabled={isSubmitting}
              className="mt-5 w-full rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white transition hover:bg-emerald-700 disabled:bg-emerald-300"
            >
              {isSubmitting ? t('common.loading') : t('pos.openSession')}
            </button>
          </div>
        ) : (
          <>
            {session.isStale && (
              <div role="alert" className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <span aria-hidden="true">⚠️</span>
                <span>
                  {L('الخزنة مفتوحة من', 'The drawer has been open since')} {formatDateTime(session.openedAt, locale)}.{' '}
                  {L('اقفلها واعمل عدّ في آخر كل يوم شغل.', 'Close and count it at the end of every business day.')}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                <div>
                  <div className="font-semibold text-slate-900">{L('خزنة مفتوحة', 'Drawer open')} · <span dir="ltr">{session.sessionNumber}</span></div>
                  <div className="text-sm text-slate-500">
                    {L('فتحها', 'Opened by')}: {session.openedBy?.fullName || '—'} · {formatDateTime(session.openedAt, locale)} · {L('افتتاحي', 'Opening')} {money(session.openingBalance)}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openReport(session.id)}
                  disabled={isReportLoading}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  🧾 {L('تقرير X', 'X report')}
                </button>
                {session.canClose ? (
                  <button
                    type="button"
                    onClick={startClosing}
                    className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
                  >
                    🔒 {L('قفل الخزنة وعدّ', 'Count and close')}
                  </button>
                ) : (
                  <span className="self-center text-xs text-slate-500">{L('اللي فتح الخزنة أو مدير بس يقدر يقفلها', 'Only the opener or a manager can close it')}</span>
                )}
              </div>
            </div>

            {report && (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {canSeeExpected ? (
                  <MetricCard label={L('كاش في الدرج (متوقع)', 'Cash in drawer (expected)')} value={money(report.expectedCash)} />
                ) : (
                  <MetricCard label={L('عمليات التحصيل', 'Collections')} value={String(report.collectionsCount)} />
                )}
                <MetricCard label={L('بطاقة', 'Card')} value={money(report.nonCash.card)} />
                <MetricCard label={L('تحويل / محفظة / أخرى', 'Transfer / wallet / other')} value={money(Number(report.nonCash.transfer) + Number(report.nonCash.other))} />
                <MetricCard label={L('مصروفات ومرتجعات', 'Expenses and refunds')} value={expensesAndRefunds > 0 ? `−${money(expensesAndRefunds)}` : money(0)} tone="danger" />
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-800">{L('حركة الجلسة', 'Session activity')}</h2>
                <span className="text-sm text-slate-500">{transactions.length} {L('عملية', 'entries')}</span>
              </div>
              {transactions.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">{L('مفيش حركة لسه', 'No activity yet')}</div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {transactions.map((tx) => {
                    const outgoing = tx.transactionType === 'cash_out' || tx.transactionType === 'refund';
                    return (
                      <li key={tx.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                        <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${TYPE_BADGES[tx.transactionType] ?? 'bg-slate-100 text-slate-700'}`}>
                          {typeLabel(tx.transactionType)}
                        </span>
                        <span className="min-w-0 flex-1 text-slate-800">{tx.description || '—'}</span>
                        {tx.reference && <span className="text-xs text-slate-500" dir="ltr">{tx.reference}</span>}
                        <span className="text-xs text-slate-500">{tx.createdBy?.fullName} · {formatDateTime(tx.createdAt, locale)}</span>
                        <span className={`w-24 text-end font-semibold ${outgoing ? 'text-red-700' : 'text-slate-900'}`}>
                          {outgoing ? '−' : ''}{money(tx.amount)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-lg font-semibold text-slate-800">{L('سجل الجلسات', 'Session history')}</h2>
          {history.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">{L('لا توجد جلسات', 'No sessions found')}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-start font-semibold">{L('الجلسة', 'Session')}</th>
                    <th className="px-3 py-2 text-start font-semibold">{L('بواسطة', 'Opened by')}</th>
                    <th className="px-3 py-2 text-start font-semibold">{L('الفتح', 'Opened')}</th>
                    <th className="px-3 py-2 text-start font-semibold">{L('القفل', 'Closed')}</th>
                    <th className="px-3 py-2 text-start font-semibold">{L('المتوقع', 'Expected')}</th>
                    <th className="px-3 py-2 text-start font-semibold">{L('المعدود', 'Counted')}</th>
                    <th className="px-3 py-2 text-start font-semibold">{L('الفرق', 'Difference')}</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((row) => {
                    const variance = Number(row.variance || 0);
                    return (
                      <tr key={row.id}>
                        <td className="px-3 py-2" dir="ltr">{row.sessionNumber}</td>
                        <td className="px-3 py-2">{row.openedBy?.fullName || '—'}</td>
                        <td className="px-3 py-2 text-slate-500">{formatDateTime(row.openedAt, locale)}</td>
                        <td className="px-3 py-2 text-slate-500">{row.closedAt ? formatDateTime(row.closedAt, locale) : L('مفتوحة', 'Open')}</td>
                        <td className="px-3 py-2">{row.expectedBalance != null ? money(row.expectedBalance) : '—'}</td>
                        <td className="px-3 py-2">{row.closingBalance != null ? money(row.closingBalance) : '—'}</td>
                        <td className={`px-3 py-2 font-medium ${row.isOpen ? '' : variance < 0 ? 'text-red-700' : variance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                          {row.isOpen ? '—' : money(row.variance)}
                        </td>
                        <td className="px-3 py-2 text-end">
                          <button type="button" onClick={() => openReport(row.id)} className="text-sm font-medium text-blue-600 hover:underline">
                            {L('التقرير', 'Report')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {closeStep && session && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => !isSubmitting && setCloseStep(null)}>
          <div role="dialog" aria-modal="true" className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div className="text-xs text-slate-500">{L('الخطوة', 'Step')} {closeStep === 'count' ? 1 : 2} {L('من 2', 'of 2')}</div>

            {closeStep === 'count' ? (
              <>
                <h2 className="mt-1 text-lg font-bold text-slate-900">{L('عدّ الفلوس اللي في الدرج', 'Count the cash in the drawer')}</h2>
                <p className="mt-1 text-sm text-slate-500">{L('اكتب عدد كل فئة. المتوقع هيظهر بعد العدّ.', 'Enter how many of each. The expected amount shows after counting.')}</p>
                <div className="mt-4 grid grid-cols-[1fr_6rem_1fr] items-center gap-x-3 gap-y-2 text-sm">
                  <span className="text-xs text-slate-500">{L('الفئة', 'Value')}</span>
                  <span className="text-xs text-slate-500">{L('العدد', 'Count')}</span>
                  <span className="text-end text-xs text-slate-500">{L('الإجمالي', 'Total')}</span>
                  {CASH_DENOMINATIONS.map((denomination) => {
                    const key = String(denomination);
                    const quantity = Number(counts[key] || 0);
                    return (
                      <div key={key} className="contents">
                        <label htmlFor={`count-${key}`} className="text-slate-800">{money(denomination)}</label>
                        <input
                          id={`count-${key}`}
                          type="number"
                          inputMode="numeric"
                          min="0"
                          step="1"
                          value={counts[key]}
                          onChange={(event) => setCounts((prev) => ({ ...prev, [key]: event.target.value }))}
                          className="w-24 rounded-lg border border-slate-200 px-2 py-1.5 text-center outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                        />
                        <span className="text-end text-slate-700">{Number.isFinite(quantity) ? money(quantity * denomination) : '—'}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-4 flex justify-between border-t border-slate-200 pt-3 font-semibold text-slate-900">
                  <span>{L('المعدود', 'Counted')}</span>
                  <span>{countTotal ? money(countTotal.total) : '—'}</span>
                </div>
              </>
            ) : preview && (
              <>
                <h2 className="mt-1 text-lg font-bold text-slate-900">{L('مراجعة قبل القفل', 'Review before closing')}</h2>
                <dl className="mt-4 space-y-1.5 text-sm">
                  <ReviewRow label={L('افتتاحي', 'Opening')} value={money(session.openingBalance)} />
                  <ReviewRow label={L('مبيعات كاش', 'Cash sales')} value={`+${money(preview.summary.sales)}`} />
                  {Number(preview.summary.cashIn) > 0 && <ReviewRow label={L('إضافة نقدية', 'Cash added')} value={`+${money(preview.summary.cashIn)}`} />}
                  <ReviewRow label={L('مصروفات وسحب كاش', 'Cash expenses and withdrawals')} value={`−${money(preview.summary.cashOut)}`} />
                  {Number(preview.summary.refunds) > 0 && <ReviewRow label={L('مرتجعات كاش', 'Cash refunds')} value={`−${money(preview.summary.refunds)}`} />}
                  <ReviewRow label={L('المتوقع في الدرج', 'Expected in drawer')} value={money(preview.expected)} strong />
                  <ReviewRow label={L('المعدود', 'Counted')} value={money(preview.counted)} strong />
                </dl>
                <div className={`mt-4 flex items-center justify-between rounded-xl px-4 py-3 text-sm font-semibold ${
                  preview.requirement === 'none' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'
                }`}>
                  <span>
                    {Number(preview.variance) === 0
                      ? L('مطابق ✓', 'Matches ✓')
                      : Number(preview.variance) < 0 ? L('عجز', 'Short') : L('زيادة', 'Over')}
                    {preview.requirement === 'reason' && ` · ${L('أكبر من', 'over')} ${VARIANCE_REASON_THRESHOLD} ${L('ج.م', 'EGP')}`}
                    {preview.requirement === 'manager' && ` · ${L('أكبر من', 'over')} ${VARIANCE_MANAGER_THRESHOLD} ${L('ج.م', 'EGP')}`}
                  </span>
                  <span dir="ltr">{money(preview.variance)}</span>
                </div>
                {!preview.allowed && (
                  <p className="mt-2 text-sm text-red-700">{L('الفرق كبير، لازم مدير هو اللي يقفل الخزنة. راجع العدّ أو اطلب المدير.', 'The difference is large: a manager must close the drawer. Recount or ask a manager.')}</p>
                )}
                {preview.requirement !== 'none' && preview.allowed && (
                  <div className="mt-4">
                    <label htmlFor="variance-reason" className="mb-1.5 block text-sm font-medium text-slate-700">{L('سبب الفرق (إجباري)', 'Reason for the difference (required)')}</label>
                    <textarea
                      id="variance-reason"
                      rows={2}
                      maxLength={500}
                      value={varianceReason}
                      onChange={(event) => setVarianceReason(event.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />
                  </div>
                )}
              </>
            )}

            {closeError && <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{closeError}</div>}

            <div className="mt-6 flex gap-2">
              {closeStep === 'count' ? (
                <button type="button" onClick={reviewCount} disabled={isSubmitting} className="flex-1 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:bg-slate-400">
                  {isSubmitting ? t('common.loading') : L('التالي: قارن بالمتوقع', 'Next: compare with expected')}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={confirmClose}
                    disabled={isSubmitting || !preview?.allowed}
                    className="flex-1 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:bg-slate-400"
                  >
                    {isSubmitting ? t('common.loading') : `🖨 ${L('قفل وطباعة تقرير Z', 'Close and print Z report')}`}
                  </button>
                  <button type="button" onClick={() => { setCloseStep('count'); setCloseError(null); }} disabled={isSubmitting} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
                    {L('رجوع للعدّ', 'Back to count')}
                  </button>
                </>
              )}
              {closeStep === 'count' && (
                <button type="button" onClick={() => setCloseStep(null)} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
                  {t('common.cancel')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {reportView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setReportView(null)}>
          <div role="dialog" aria-modal="true" className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div id="pos-report-print-root" className="text-sm">
              <div className="text-center">
                <div className="text-lg font-bold text-slate-900">
                  {reportView.kind === 'Z' ? L('تقرير Z (قفل الخزنة)', 'Z report (drawer closed)') : L('تقرير X (الخزنة مفتوحة)', 'X report (drawer open)')}
                </div>
                <div className="mt-1 text-slate-600" dir="ltr">{reportView.session.sessionNumber}</div>
              </div>
              <dl className="mt-4 space-y-1.5">
                <ReviewRow label={L('فتحها', 'Opened by')} value={`${reportView.session.openedBy?.fullName || '—'} · ${formatDateTime(reportView.session.openedAt, locale)}`} />
                {reportView.session.closedAt && (
                  <ReviewRow label={L('قفلها', 'Closed by')} value={`${reportView.session.closedBy?.fullName || '—'} · ${formatDateTime(reportView.session.closedAt, locale)}`} />
                )}
              </dl>
              <h3 className="mt-4 border-t border-slate-200 pt-3 font-semibold text-slate-800">{L('الكاش', 'Cash')}</h3>
              <dl className="mt-2 space-y-1.5">
                <ReviewRow label={L('افتتاحي', 'Opening')} value={money(reportView.report.openingBalance)} />
                <ReviewRow label={L('مبيعات كاش', 'Cash sales')} value={money(reportView.report.cashSales)} />
                {Number(reportView.report.cashIn) > 0 && <ReviewRow label={L('إضافة نقدية', 'Cash added')} value={money(reportView.report.cashIn)} />}
                <ReviewRow label={L('مصروفات وسحب كاش', 'Cash expenses and withdrawals')} value={`−${money(reportView.report.cashOut)}`} />
                <ReviewRow label={L('مرتجعات كاش', 'Cash refunds')} value={`−${money(reportView.report.cashRefunds)}`} />
                {reportView.report.expectedCash != null && <ReviewRow label={L('المتوقع في الدرج', 'Expected in drawer')} value={money(reportView.report.expectedCash)} strong />}
                {reportView.report.counted != null && <ReviewRow label={L('المعدود', 'Counted')} value={money(reportView.report.counted)} strong />}
                {reportView.report.variance != null && <ReviewRow label={L('الفرق', 'Difference')} value={money(reportView.report.variance)} strong />}
                {reportView.report.varianceReason && <ReviewRow label={L('سبب الفرق', 'Reason')} value={reportView.report.varianceReason} />}
              </dl>
              <h3 className="mt-4 border-t border-slate-200 pt-3 font-semibold text-slate-800">{L('غير الكاش', 'Non-cash')}</h3>
              <dl className="mt-2 space-y-1.5">
                <ReviewRow label={L('بطاقة', 'Card')} value={money(reportView.report.nonCash.card)} />
                <ReviewRow label={L('تحويل', 'Transfer')} value={money(reportView.report.nonCash.transfer)} />
                <ReviewRow label={L('أخرى', 'Other')} value={money(reportView.report.nonCash.other)} />
                {Number(reportView.report.nonCash.refunds) > 0 && <ReviewRow label={L('مرتجعات غير كاش', 'Non-cash refunds')} value={`−${money(reportView.report.nonCash.refunds)}`} />}
              </dl>
              <dl className="mt-4 space-y-1.5 border-t border-slate-200 pt-3">
                <ReviewRow label={L('عدد عمليات التحصيل', 'Collections')} value={String(reportView.report.collectionsCount)} />
              </dl>
              {reportView.report.cashCount && Object.keys(reportView.report.cashCount).length > 0 && (
                <>
                  <h3 className="mt-4 border-t border-slate-200 pt-3 font-semibold text-slate-800">{L('العدّ بالفئات', 'Count by value')}</h3>
                  <dl className="mt-2 space-y-1.5">
                    {CASH_DENOMINATIONS.filter((d) => reportView.report.cashCount?.[String(d)]).map((d) => (
                      <ReviewRow key={d} label={`${money(d)} × ${reportView.report.cashCount![String(d)]}`} value={money(d * reportView.report.cashCount![String(d)])} />
                    ))}
                  </dl>
                </>
              )}
            </div>
            <div className="mt-6 flex gap-2">
              <button type="button" onClick={() => window.print()} className="flex-1 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800">
                🖨 {L('طباعة', 'Print')}
              </button>
              <button type="button" onClick={() => setReportView(null)} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
                {L('إغلاق', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #pos-report-print-root,
          #pos-report-print-root * {
            visibility: visible;
          }
          #pos-report-print-root {
            position: absolute;
            inset: 0;
            padding: 16px;
            background: #fff;
          }
        }
      `}</style>
    </DashboardLayout>
  );
}

function MetricCard({ label, value, tone }: { label: string; value: string; tone?: 'danger' }) {
  return (
    <div className="rounded-xl bg-slate-100 px-4 py-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-1 text-xl font-semibold ${tone === 'danger' ? 'text-red-700' : 'text-slate-900'}`}>{value}</div>
    </div>
  );
}

function ReviewRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>
      <dt className={strong ? '' : 'text-slate-500'}>{label}</dt>
      <dd className="text-end">{value}</dd>
    </div>
  );
}
