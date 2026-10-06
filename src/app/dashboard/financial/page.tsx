'use client';

import { useEffect, useMemo, useState } from 'react';
import DashboardLayout from '@/components/DashboardLayout';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { formatCurrency, formatDate } from '@/lib/utils';

type RangePreset = 'today' | 'last7' | 'thisMonth' | 'previousMonth' | 'custom';

type SummaryResponse = {
  role: string;
  restricted: boolean;
  timezone: string;
  range: {
    preset: RangePreset;
    startDate: string;
    endDate: string;
  };
  grossRevenue?: number;
  refunds: number;
  netRevenue?: number;
  actualCollected: number;
  outstanding?: number;
  operatingExpenses?: number;
  workerSalariesAndAdvances?: number;
  collectedByMethod: {
    cash: number;
    bank: number;
    wallet: number;
  };
};

type LedgerRow = {
  movement_date: string;
  movement_type: string;
  reference: string;
  details: string;
  payment_method_raw: string | null;
  payment_method_group: string;
  amount_in: string;
  amount_out: string;
  actor: string | null;
  notes: string | null;
};

const movementFilterValues = [
  'all',
  'customer_payment',
  'partial_customer_payment',
  'final_payment_on_delivery',
  'refund',
  'manual_operating_expense',
  'pos_cash_out_linked_expense',
  'worker_salary',
  'worker_advance',
] as const;

const paymentFilterValues = ['all', 'cash', 'bank', 'wallet', 'other', 'none'] as const;

type ExpenseFormState = {
  amount: string;
  paymentMethod: 'cash' | 'transfer' | 'instapay' | 'wallet';
  description: string;
  expenseDate: string;
};

function getTodayInputValue(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export default function FinancialPage() {
  const { user } = useAuth();
  const { t, locale } = useLocale();

  const [preset, setPreset] = useState<RangePreset>('today');
  const [startDate, setStartDate] = useState(getTodayInputValue());
  const [endDate, setEndDate] = useState(getTodayInputValue());
  const [movementType, setMovementType] = useState<string>('all');
  const [paymentMethod, setPaymentMethod] = useState<string>('all');
  const [searchText, setSearchText] = useState('');

  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [ledgerRows, setLedgerRows] = useState<LedgerRow[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isSavingExpense, setIsSavingExpense] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [expenseForm, setExpenseForm] = useState<ExpenseFormState>({
    amount: '0.00',
    paymentMethod: 'cash',
    description: '',
    expenseDate: getTodayInputValue(),
  });

  const isManagerView = user?.role === 'admin' || user?.role === 'manager';
  const isCashierView = user?.role === 'cashier';

  const methodLabel = (method: string | null | undefined): string => {
    const key = `financial.methods.${String(method || 'none').toLowerCase()}`;
    const translated = t(key);
    return translated === key ? String(method || '-') : translated;
  };

  const movementTypeLabel = (type: string): string => {
    const key = `financial.movementTypes.${type}`;
    const translated = t(key);
    return translated === key ? type : translated;
  };

  const loadData = async () => {
    if (!user) return;

    setIsLoading(true);
    setError(null);

    try {
      const summaryParams = new URLSearchParams({ preset });
      if (preset === 'custom') {
        summaryParams.set('startDate', startDate);
        summaryParams.set('endDate', endDate);
      }

      const ledgerParams = new URLSearchParams({
        preset,
        movementType,
        paymentMethod,
        search: searchText,
        limit: '300',
      });

      if (preset === 'custom') {
        ledgerParams.set('startDate', startDate);
        ledgerParams.set('endDate', endDate);
      }

      const [summaryResponse, ledgerResponse] = await Promise.all([
        fetch(`/api/financial/summary?${summaryParams.toString()}`, { cache: 'no-store' }),
        fetch(`/api/financial/ledger?${ledgerParams.toString()}`, { cache: 'no-store' }),
      ]);

      if (!summaryResponse.ok) {
        const data = await summaryResponse.json().catch(() => ({ error: 'Failed to load summary' }));
        throw new Error(data.error || 'Failed to load summary');
      }

      if (!ledgerResponse.ok) {
        const data = await ledgerResponse.json().catch(() => ({ error: 'Failed to load ledger' }));
        throw new Error(data.error || 'Failed to load ledger');
      }

      const summaryData = (await summaryResponse.json()) as SummaryResponse;
      const ledgerData = (await ledgerResponse.json()) as { rows: LedgerRow[] };

      setSummary(summaryData);
      setLedgerRows(Array.isArray(ledgerData.rows) ? ledgerData.rows : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load financial analytics');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, preset, startDate, endDate, movementType, paymentMethod]);

  const applySearch = async (event: React.FormEvent) => {
    event.preventDefault();
    await loadData();
  };

  const onSubmitExpense = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    try {
      setIsSavingExpense(true);

      const response = await fetch('/api/financial/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: expenseForm.amount,
          paymentMethod: expenseForm.paymentMethod,
          description: expenseForm.description,
          expenseDate: `${expenseForm.expenseDate}T12:00:00`,
          idempotencyKey: crypto.randomUUID(),
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Failed to create operating expense');
      }

      setIsExpenseModalOpen(false);
      setExpenseForm({
        amount: '0.00',
        paymentMethod: 'cash',
        description: '',
        expenseDate: getTodayInputValue(),
      });

      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create operating expense');
    } finally {
      setIsSavingExpense(false);
    }
  };

  const kpiCards = useMemo(() => {
    if (!summary) return [];

    if (isCashierView || summary.restricted) {
      return [
        { title: t('financial.actualCollected'), value: formatCurrency(summary.actualCollected || 0, locale), tone: 'bg-emerald-600' },
        { title: t('financial.refunds'), value: formatCurrency(summary.refunds || 0, locale), tone: 'bg-rose-600' },
        { title: t('financial.cash'), value: formatCurrency(summary.collectedByMethod.cash || 0, locale), tone: 'bg-sky-600' },
        { title: t('financial.bankTransfers'), value: formatCurrency(summary.collectedByMethod.bank || 0, locale), tone: 'bg-indigo-600' },
        { title: t('financial.wallet'), value: formatCurrency(summary.collectedByMethod.wallet || 0, locale), tone: 'bg-violet-600' },
      ];
    }

    return [
      { title: t('financial.grossRevenue'), value: formatCurrency(summary.grossRevenue || 0, locale), tone: 'bg-blue-600' },
      { title: t('financial.refunds'), value: formatCurrency(summary.refunds || 0, locale), tone: 'bg-rose-600' },
      { title: t('financial.netRevenue'), value: formatCurrency(summary.netRevenue || 0, locale), tone: 'bg-emerald-700' },
      { title: t('financial.actualCollected'), value: formatCurrency(summary.actualCollected || 0, locale), tone: 'bg-emerald-600' },
      { title: t('financial.outstanding'), value: formatCurrency(summary.outstanding || 0, locale), tone: 'bg-amber-600' },
      { title: t('financial.cash'), value: formatCurrency(summary.collectedByMethod.cash || 0, locale), tone: 'bg-sky-600' },
      { title: t('financial.bankTransfers'), value: formatCurrency(summary.collectedByMethod.bank || 0, locale), tone: 'bg-indigo-600' },
      { title: t('financial.wallet'), value: formatCurrency(summary.collectedByMethod.wallet || 0, locale), tone: 'bg-violet-600' },
      { title: t('financial.operatingExpenses'), value: formatCurrency(summary.operatingExpenses || 0, locale), tone: 'bg-orange-600' },
      { title: t('financial.workerSalariesAdvances'), value: formatCurrency(summary.workerSalariesAndAdvances || 0, locale), tone: 'bg-fuchsia-700' },
    ];
  }, [summary, isCashierView, locale, t]);

  if (user?.role === 'worker') {
    return (
      <DashboardLayout>
        <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-red-700">
          {locale === 'ar' ? 'غير مصرح لك بالوصول إلى هذه الصفحة.' : 'You are not authorized to access this page.'}
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="rounded-xl bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">{t('financial.title')}</h1>
              <p className="mt-1 text-sm text-gray-600">{t('financial.subtitle')}</p>
              {summary?.restricted && (
                <p className="mt-2 text-xs font-medium text-amber-700">{t('financial.restrictedHint')}</p>
              )}
            </div>

            {isManagerView && (
              <button
                type="button"
                onClick={() => setIsExpenseModalOpen(true)}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                {t('financial.addExpense')}
              </button>
            )}
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-5">
            <select
              value={preset}
              onChange={(event) => setPreset(event.target.value as RangePreset)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            >
              <option value="today">{t('financial.today')}</option>
              <option value="last7">{t('financial.last7')}</option>
              <option value="thisMonth">{t('financial.thisMonth')}</option>
              <option value="previousMonth">{t('financial.previousMonth')}</option>
              <option value="custom">{t('financial.customRange')}</option>
            </select>

            <select
              value={movementType}
              onChange={(event) => setMovementType(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            >
              {movementFilterValues.map((value) => (
                <option key={value} value={value}>
                  {value === 'all' ? t('financial.allMovements') : movementTypeLabel(value)}
                </option>
              ))}
            </select>

            <select
              value={paymentMethod}
              onChange={(event) => setPaymentMethod(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            >
              {paymentFilterValues.map((value) => (
                <option key={value} value={value}>
                  {value === 'all' ? t('financial.allMethods') : methodLabel(value)}
                </option>
              ))}
            </select>

            {preset === 'custom' ? (
              <>
                <input
                  type="date"
                  value={startDate}
                  onChange={(event) => setStartDate(event.target.value)}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
                <input
                  type="date"
                  value={endDate}
                  onChange={(event) => setEndDate(event.target.value)}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </>
            ) : (
              <div className="rounded-lg border border-dashed border-gray-200 px-3 py-2 text-xs text-gray-500 md:col-span-2 lg:col-span-2">
                {summary ? `${summary.range.startDate} -> ${summary.range.endDate} (${summary.timezone})` : '-'}
              </div>
            )}
          </div>

          <form onSubmit={applySearch} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder={t('financial.searchPlaceholder')}
              className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-lg bg-gray-800 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-900"
            >
              {t('financial.apply')}
            </button>
          </form>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {isLoading ? (
          <div className="rounded-lg bg-white p-6 text-gray-600 shadow-sm">{t('common.loading')}</div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
              {kpiCards.map((card) => (
                <div key={card.title} className="rounded-xl bg-white p-4 shadow-sm">
                  <div className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold text-white ${card.tone}`}>
                    {card.title}
                  </div>
                  <p className="mt-3 text-xl font-bold text-gray-900">{card.value}</p>
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-white p-4 shadow-sm">
              <h2 className="mb-4 text-lg font-semibold text-gray-900">{t('financial.ledgerTitle')}</h2>
              {ledgerRows.length === 0 ? (
                <div className="rounded-lg border border-dashed border-gray-300 p-6 text-center text-gray-500">
                  {t('financial.noLedgerData')}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200 text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-3 py-2 text-start font-semibold text-gray-600">{t('common.date')}</th>
                        <th className="px-3 py-2 text-start font-semibold text-gray-600">{t('financial.movementType')}</th>
                        <th className="px-3 py-2 text-start font-semibold text-gray-600">{t('financial.reference')}</th>
                        <th className="px-3 py-2 text-start font-semibold text-gray-600">{t('financial.customerDescription')}</th>
                        <th className="px-3 py-2 text-start font-semibold text-gray-600">{t('financial.paymentMethod')}</th>
                        <th className="px-3 py-2 text-start font-semibold text-emerald-700">{t('financial.amountIn')}</th>
                        <th className="px-3 py-2 text-start font-semibold text-rose-700">{t('financial.amountOut')}</th>
                        <th className="px-3 py-2 text-start font-semibold text-gray-600">{t('financial.user')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {ledgerRows.map((row, index) => (
                        <tr key={`${row.reference}-${index}`}>
                          <td className="whitespace-nowrap px-3 py-2 text-gray-600">{formatDate(row.movement_date, locale)}</td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <span className="rounded-full bg-gray-100 px-2 py-1 text-xs font-semibold text-gray-700">
                              {movementTypeLabel(row.movement_type)}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 font-medium text-gray-800">{row.reference}</td>
                          <td className="px-3 py-2 text-gray-700">{row.details}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-gray-700">{methodLabel(row.payment_method_group || row.payment_method_raw)}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-semibold text-emerald-700">{formatCurrency(row.amount_in, locale)}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-semibold text-rose-700">{formatCurrency(row.amount_out, locale)}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-gray-600">{row.actor || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {isExpenseModalOpen && isManagerView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={onSubmitExpense} className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl">
            <h3 className="text-lg font-semibold text-gray-900">{t('financial.addExpense')}</h3>

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">{t('financial.expenseAmount')}</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={expenseForm.amount}
                  onChange={(event) => setExpenseForm((current) => ({ ...current, amount: event.target.value }))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">{t('financial.expenseMethod')}</label>
                <select
                  value={expenseForm.paymentMethod}
                  onChange={(event) => setExpenseForm((current) => ({ ...current, paymentMethod: event.target.value as ExpenseFormState['paymentMethod'] }))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                >
                  <option value="cash">{methodLabel('cash')}</option>
                  <option value="transfer">{methodLabel('transfer')}</option>
                  <option value="instapay">{methodLabel('instapay')}</option>
                  <option value="wallet">{methodLabel('wallet')}</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-sm font-medium text-gray-700">{t('financial.expenseDescription')}</label>
                <input
                  type="text"
                  value={expenseForm.description}
                  onChange={(event) => setExpenseForm((current) => ({ ...current, description: event.target.value }))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">{t('financial.expenseDate')}</label>
                <input
                  type="date"
                  value={expenseForm.expenseDate}
                  onChange={(event) => setExpenseForm((current) => ({ ...current, expenseDate: event.target.value }))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  required
                />
              </div>
            </div>

            <div className="mt-6 flex gap-3">
              <button
                type="submit"
                disabled={isSavingExpense}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:bg-blue-300"
              >
                {isSavingExpense ? t('common.loading') : t('financial.saveExpense')}
              </button>
              <button
                type="button"
                onClick={() => setIsExpenseModalOpen(false)}
                className="rounded-lg bg-gray-200 px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-300"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </div>
      )}
    </DashboardLayout>
  );
}
