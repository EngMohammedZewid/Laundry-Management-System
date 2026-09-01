'use client';

import { useEffect, useState } from 'react';
import DashboardLayout from '@/components/DashboardLayout';
import { useLocale } from '@/contexts/LocaleContext';
import { formatCurrency, formatDateTime } from '@/lib/utils';

interface PosSession {
  id: number;
  sessionNumber: string;
  userId: number;
  openingBalance: string;
  closingBalance: string | null;
  expectedBalance: string | null;
  variance: string | null;
  isOpen: boolean;
  openedAt: string;
  closedAt: string | null;
  notes: string | null;
  openedBy?: {
    id: number;
    fullName: string;
    username: string;
  } | null;
}

interface PosTransaction {
  id: number;
  transactionType: string;
  amount: string;
  description: string | null;
  reference?: string | null;
  createdBy?: {
    id: number;
    fullName: string;
    username: string;
  } | null;
  createdAt: string;
}

export default function POSPage() {
  const { t, locale } = useLocale();
  const [openingBalance, setOpeningBalance] = useState('0');
  const [session, setSession] = useState<PosSession | null>(null);
  const [history, setHistory] = useState<PosSession[]>([]);
  const [transactions, setTransactions] = useState<PosTransaction[]>([]);
  const [cashInAmount, setCashInAmount] = useState('0.00');
  const [cashInReason, setCashInReason] = useState('');
  const [cashOutAmount, setCashOutAmount] = useState('0.00');
  const [cashOutReason, setCashOutReason] = useState('');
  const [closingBalance, setClosingBalance] = useState('0.00');
  const [isLoading, setIsLoading] = useState(true);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSession = async () => {
    try {
      setIsLoading(true);
      const response = await fetch('/api/pos/sessions');
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to load POS session');
      }

      setSession(data.session);
      setTransactions(data.transactions || []);
    } catch (err) {
      console.error('Failed to load POS session', err);
      setError(err instanceof Error ? err.message : 'Failed to load POS session');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSession();
    loadHistory();
  }, []);

  const loadHistory = async () => {
    try {
      setIsHistoryLoading(true);
      const response = await fetch('/api/pos/sessions/history', { cache: 'no-store' });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to load POS session history');
      }

      setHistory(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to load POS session history', err);
      setError(err instanceof Error ? err.message : 'Failed to load POS session history');
    } finally {
      setIsHistoryLoading(false);
    }
  };

  const handleOpenSession = async () => {
    const parsedBalance = Number(openingBalance);

    if (!Number.isFinite(parsedBalance) || parsedBalance < 0) {
      setError('Opening balance must be a non-negative number');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      const response = await fetch('/api/pos/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ openingBalance: parsedBalance }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to open POS session');
      }

      setSession(data.session);
      setTransactions(data.transactions || []);
      setOpeningBalance('0');
      loadHistory();
    } catch (err) {
      console.error('Failed to open POS session', err);
      setError(err instanceof Error ? err.message : 'Failed to open POS session');
    } finally {
      setIsSubmitting(false);
    }
  };

  const postCashTransaction = async (type: 'cash-in' | 'cash-out') => {
    const amount = type === 'cash-in' ? cashInAmount : cashOutAmount;
    const reason = type === 'cash-in' ? cashInReason : cashOutReason;

    if (!session) {
      setError(locale === 'en' ? 'Open a POS session first.' : 'قم بفتح جلسة نقاط البيع أولاً.');
      return;
    }

    if (!reason.trim()) {
      setError(locale === 'en' ? 'Reason is required.' : 'سبب العملية مطلوب.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      const response = await fetch(`/api/pos/transactions/${type}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount,
          description: reason,
          idempotencyKey: crypto.randomUUID(),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to post transaction');
      }

      if (type === 'cash-in') {
        setCashInAmount('0.00');
        setCashInReason('');
      } else {
        setCashOutAmount('0.00');
        setCashOutReason('');
      }

      await loadSession();
      await loadHistory();
    } catch (err) {
      console.error('Failed to post POS transaction', err);
      setError(err instanceof Error ? err.message : 'Failed to post transaction');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCloseSession = async () => {
    if (!session) return;

    try {
      setIsSubmitting(true);
      setError(null);

      const response = await fetch(`/api/pos/sessions/${session.id}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actualClosingBalance: closingBalance,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to close session');
      }

      setSession(data.session || null);
      setClosingBalance('0.00');
      await loadSession();
      await loadHistory();
    } catch (err) {
      console.error('Failed to close POS session', err);
      setError(err instanceof Error ? err.message : 'Failed to close session');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-gray-800">{t('pos.title')}</h1>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-lg shadow-sm p-6">
            <h2 className="text-lg font-semibold text-gray-800 mb-4">
              {t('pos.openSession')}
            </h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  {t('pos.openingBalance')}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  placeholder="0.00"
                  disabled={!!session || isSubmitting}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none disabled:bg-gray-100"
                />
              </div>
              <button
                onClick={handleOpenSession}
                disabled={!!session || isSubmitting}
                className="w-full px-4 py-3 bg-green-600 hover:bg-green-700 disabled:bg-gray-400 text-white font-semibold rounded-lg transition-colors"
              >
                {isSubmitting ? t('common.loading') : t('pos.openSession')}
              </button>
            </div>
          </div>

          <div className="bg-white rounded-lg shadow-sm p-6">
            <h2 className="text-lg font-semibold text-gray-800 mb-4">
              {t('pos.currentSession')}
            </h2>
            {isLoading ? (
              <div className="text-center py-8 text-gray-500">{t('common.loading')}</div>
            ) : session ? (
              <div className="space-y-3 text-sm text-gray-700">
                <div><span className="font-medium">{locale === 'en' ? 'Session' : 'الجلسة'}:</span> {session.sessionNumber}</div>
                <div><span className="font-medium">{locale === 'en' ? 'Opened by' : 'بواسطة'}:</span> {session.openedBy?.fullName || '-'}</div>
                <div><span className="font-medium">{locale === 'en' ? 'Opening balance' : 'الرصيد الافتتاحي'}:</span> {formatCurrency(session.openingBalance, locale)}</div>
                <div><span className="font-medium">{locale === 'en' ? 'Expected balance' : 'الرصيد المتوقع'}:</span> {formatCurrency(session.expectedBalance || '0', locale)}</div>
                <div><span className="font-medium">{locale === 'en' ? 'Started' : 'بدأت'}:</span> {formatDateTime(session.openedAt, locale)}</div>
                <div><span className="font-medium">{locale === 'en' ? 'Status' : 'الحالة'}:</span> {locale === 'en' ? 'Open' : 'مفتوح'}</div>
              </div>
            ) : (
              <div className="text-center py-8 text-gray-500">
                {locale === 'en' ? 'No active session' : 'لا توجد جلسة نشطة'}
              </div>
            )}
          </div>
        </div>

        {session?.isOpen && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-white rounded-lg shadow-sm p-6 space-y-3">
              <h3 className="text-base font-semibold text-gray-800">{locale === 'en' ? 'Cash In' : 'إضافة نقدية'}</h3>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={cashInAmount}
                onChange={(e) => setCashInAmount(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2"
              />
              <input
                type="text"
                value={cashInReason}
                onChange={(e) => setCashInReason(e.target.value)}
                placeholder={locale === 'en' ? 'Reason' : 'السبب'}
                className="w-full rounded-lg border border-gray-300 px-3 py-2"
              />
              <button
                onClick={() => postCashTransaction('cash-in')}
                disabled={isSubmitting}
                className="w-full rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:bg-gray-400"
              >
                {locale === 'en' ? 'Add Cash' : 'إضافة'}
              </button>
            </div>

            <div className="bg-white rounded-lg shadow-sm p-6 space-y-3">
              <h3 className="text-base font-semibold text-gray-800">{locale === 'en' ? 'Cash Out' : 'سحب نقدي'}</h3>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={cashOutAmount}
                onChange={(e) => setCashOutAmount(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2"
              />
              <input
                type="text"
                value={cashOutReason}
                onChange={(e) => setCashOutReason(e.target.value)}
                placeholder={locale === 'en' ? 'Reason' : 'السبب'}
                className="w-full rounded-lg border border-gray-300 px-3 py-2"
              />
              <button
                onClick={() => postCashTransaction('cash-out')}
                disabled={isSubmitting}
                className="w-full rounded-lg bg-amber-600 px-4 py-2 font-semibold text-white hover:bg-amber-700 disabled:bg-gray-400"
              >
                {locale === 'en' ? 'Withdraw Cash' : 'سحب'}
              </button>
            </div>

            <div className="bg-white rounded-lg shadow-sm p-6 space-y-3">
              <h3 className="text-base font-semibold text-gray-800">{t('pos.closeSession')}</h3>
              <input
                type="number"
                step="0.01"
                min="0"
                value={closingBalance}
                onChange={(e) => setClosingBalance(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-gray-300 px-3 py-2"
              />
              <button
                onClick={handleCloseSession}
                disabled={isSubmitting}
                className="w-full rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800 disabled:bg-gray-400"
              >
                {locale === 'en' ? 'Close Session' : 'إغلاق الجلسة'}
              </button>
            </div>
          </div>
        )}

        <div className="bg-white rounded-lg shadow-sm p-6">
          <h2 className="text-lg font-semibold text-gray-800 mb-4">
            {t('pos.transactions')}
          </h2>
          {transactions.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-3 py-2 text-left text-xs font-semibold uppercase text-gray-500">{locale === 'en' ? 'Type' : 'النوع'}</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold uppercase text-gray-500">{locale === 'en' ? 'Amount' : 'المبلغ'}</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold uppercase text-gray-500">{locale === 'en' ? 'Description' : 'الوصف'}</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold uppercase text-gray-500">{locale === 'en' ? 'Reference' : 'المرجع'}</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold uppercase text-gray-500">{locale === 'en' ? 'Created By' : 'أنشأها'}</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold uppercase text-gray-500">{locale === 'en' ? 'Timestamp' : 'الوقت'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="px-3 py-2">{t(`pos.transactionTypes.${tx.transactionType}`)}</td>
                      <td className="px-3 py-2 font-semibold">{formatCurrency(tx.amount, locale)}</td>
                      <td className="px-3 py-2">{tx.description || '-'}</td>
                      <td className="px-3 py-2">{tx.reference || '-'}</td>
                      <td className="px-3 py-2">{tx.createdBy?.fullName || '-'}</td>
                      <td className="px-3 py-2 text-gray-500">{formatDateTime(tx.createdAt, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-center py-8 text-gray-500">
              {locale === 'en' ? 'No transactions yet' : 'لا توجد معاملات بعد'}
            </div>
          )}
        </div>

        <div className="bg-white rounded-lg shadow-sm p-6">
          <h2 className="text-lg font-semibold text-gray-800 mb-4">
            {locale === 'en' ? 'Session History' : 'سجل الجلسات'}
          </h2>
          {isHistoryLoading ? (
            <div className="text-center py-8 text-gray-500">{t('common.loading')}</div>
          ) : history.length === 0 ? (
            <div className="text-center py-8 text-gray-500">{locale === 'en' ? 'No sessions found' : 'لا توجد جلسات'}</div>
          ) : (
            <div className="overflow-x-auto">
              <table
                dir={locale === 'ar' ? 'rtl' : 'ltr'}
                className="w-full text-sm"
              >
                <thead className="bg-gray-50">
                  <tr>
                    <th className={`px-3 py-2 text-xs font-semibold uppercase text-gray-500 ${locale === 'ar' ? 'text-right' : 'text-left'}`}>{locale === 'en' ? 'Session' : 'الجلسة'}</th>
                    <th className={`px-3 py-2 text-xs font-semibold uppercase text-gray-500 ${locale === 'ar' ? 'text-right' : 'text-left'}`}>{locale === 'en' ? 'Opened By' : 'بواسطة'}</th>
                    <th className={`px-3 py-2 text-xs font-semibold uppercase text-gray-500 ${locale === 'ar' ? 'text-right' : 'text-left'}`}>{locale === 'en' ? 'Opened At' : 'وقت الفتح'}</th>
                    <th className={`px-3 py-2 text-xs font-semibold uppercase text-gray-500 ${locale === 'ar' ? 'text-right' : 'text-left'}`}>{locale === 'en' ? 'Closed At' : 'وقت الإغلاق'}</th>
                    <th className={`px-3 py-2 text-xs font-semibold uppercase text-gray-500 ${locale === 'ar' ? 'text-right' : 'text-left'}`}>{locale === 'en' ? 'Opening' : 'الافتتاحي'}</th>
                    <th className={`px-3 py-2 text-xs font-semibold uppercase text-gray-500 ${locale === 'ar' ? 'text-right' : 'text-left'}`}>{locale === 'en' ? 'Expected' : 'المتوقع'}</th>
                    <th className={`px-3 py-2 text-xs font-semibold uppercase text-gray-500 ${locale === 'ar' ? 'text-right' : 'text-left'}`}>{locale === 'en' ? 'Closing' : 'الفعلي'}</th>
                    <th className={`px-3 py-2 text-xs font-semibold uppercase text-gray-500 ${locale === 'ar' ? 'text-right' : 'text-left'}`}>{locale === 'en' ? 'Variance' : 'الفرق'}</th>
                    <th className={`px-3 py-2 text-xs font-semibold uppercase text-gray-500 ${locale === 'ar' ? 'text-right' : 'text-left'}`}>{locale === 'en' ? 'Status' : 'الحالة'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {history.map((row) => (
                    <tr key={row.id}>
                      <td className="px-3 py-2">{row.sessionNumber}</td>
                      <td className="px-3 py-2">{row.openedBy?.fullName || '-'}</td>
                      <td className="px-3 py-2 text-gray-500">{formatDateTime(row.openedAt, locale)}</td>
                      <td className="px-3 py-2 text-gray-500">{row.closedAt ? formatDateTime(row.closedAt, locale) : '-'}</td>
                      <td className="px-3 py-2">{formatCurrency(row.openingBalance, locale)}</td>
                      <td className="px-3 py-2">{formatCurrency(row.expectedBalance || '0', locale)}</td>
                      <td className="px-3 py-2">{row.closingBalance ? formatCurrency(row.closingBalance, locale) : '-'}</td>
                      <td className="px-3 py-2">{row.variance ? formatCurrency(row.variance, locale) : '-'}</td>
                      <td className="px-3 py-2">{row.isOpen ? (locale === 'en' ? 'Open' : 'مفتوح') : (locale === 'en' ? 'Closed' : 'مغلقة')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
