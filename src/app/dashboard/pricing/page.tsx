'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import DashboardLayout from '@/components/DashboardLayout';
import { useLocale } from '@/contexts/LocaleContext';
import { formatCurrency } from '@/lib/utils';
import { CATALOG_ERROR_MESSAGES, findMissingPrices, validatePrice } from '@/lib/catalog';

interface Service { id: number; nameEn: string; nameAr: string; isActive: boolean }
interface Item { id: number; nameEn: string; nameAr: string; isActive: boolean; categoryId: number | null }
interface Category { id: number; nameEn: string; nameAr: string; isActive: boolean }
interface PricingRow { id: number; serviceId: number; itemId: number; price: string; isOffered: boolean }

const cellKey = (serviceId: number, itemId: number) => `${serviceId}:${itemId}`;

export default function PricingPage() {
  const { t, locale } = useLocale();
  const L = useCallback((ar: string, en: string) => (locale === 'ar' ? ar : en), [locale]);
  const headers = { 'Content-Type': 'application/json', 'Accept-Language': locale };
  const nameOf = (entry: { nameAr: string; nameEn: string }) => (locale === 'en' ? entry.nameEn : entry.nameAr);

  const [services, setServices] = useState<Service[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [pricing, setPricing] = useState<PricingRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<number | 'all'>('all');
  const [onlyMissing, setOnlyMissing] = useState(false);

  // One cell at a time, identified by its service and item (not by a price row id,
  // which every unpriced cell would share).
  const [editingCell, setEditingCell] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [cellError, setCellError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [bulk, setBulk] = useState<{ service: Service; price: string; categoryId: string; onlyMissing: boolean } | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const responses = await Promise.all([
        fetch('/api/services', { cache: 'no-store' }),
        fetch('/api/items', { cache: 'no-store' }),
        fetch('/api/categories', { cache: 'no-store' }),
        fetch('/api/pricing?all=true', { cache: 'no-store' }),
      ]);
      const [s, i, c, p] = await Promise.all(responses.map((r) => r.json()));
      const failed = responses.findIndex((r) => !r.ok);
      if (failed >= 0) throw new Error([s, i, c, p][failed]?.error);
      setServices(s);
      setItems(i);
      setCategories(c);
      setPricing(p);
    } catch (error) {
      setPageError(error instanceof Error && error.message ? error.message : L('تعذّر تحميل الأسعار', 'Failed to load prices'));
    } finally {
      setIsLoading(false);
    }
  }, [L]);

  useEffect(() => {
    // Initial load; state is set once the requests resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const priceByCell = useMemo(() => new Map(pricing.map((row) => [cellKey(row.serviceId, row.itemId), row])), [pricing]);
  const missing = useMemo(() => findMissingPrices(services, items, pricing), [services, items, pricing]);
  const missingKeys = useMemo(() => new Set(missing.map((m) => cellKey(m.serviceId, m.itemId))), [missing]);

  // Active first, stopped ones last; columns limited to the chosen category.
  const rows = useMemo(() => [...services].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.id - b.id), [services]);
  const columns = useMemo(() => {
    const inCategory = items.filter((item) => categoryFilter === 'all' || item.categoryId === categoryFilter);
    const visible = onlyMissing ? inCategory.filter((item) => rows.some((s) => missingKeys.has(cellKey(s.id, item.id)))) : inCategory;
    return visible.sort((a, b) => Number(b.isActive) - Number(a.isActive) || (a.categoryId ?? 0) - (b.categoryId ?? 0) || a.id - b.id);
  }, [items, categoryFilter, onlyMissing, rows, missingKeys]);
  const categoryName = (id: number | null) => {
    const category = categories.find((c) => c.id === id);
    return category ? nameOf(category) : L('غير مصنف', 'Uncategorized');
  };

  const startEdit = (serviceId: number, itemId: number) => {
    const row = priceByCell.get(cellKey(serviceId, itemId));
    setEditingCell(cellKey(serviceId, itemId));
    setDraft(row?.isOffered ? String(Number(row.price)) : '');
    setCellError(null);
  };

  const cancelEdit = () => {
    setEditingCell(null);
    setCellError(null);
  };

  const replaceRow = (row: PricingRow) => {
    setPricing((prev) => [...prev.filter((p) => cellKey(p.serviceId, p.itemId) !== cellKey(row.serviceId, row.itemId)), row]);
  };

  const savePrice = async (serviceId: number, itemId: number) => {
    const parsed = validatePrice(draft);
    if (!parsed.ok) {
      setCellError(CATALOG_ERROR_MESSAGES[parsed.error][locale]);
      return;
    }
    try {
      setIsSaving(true);
      const response = await fetch('/api/pricing', { method: 'POST', headers, body: JSON.stringify({ serviceId, itemId, price: parsed.price }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      replaceRow(data);
      setEditingCell(null);
    } catch (error) {
      setCellError(error instanceof Error && error.message ? error.message : L('تعذّر الحفظ', 'Failed to save'));
    } finally {
      setIsSaving(false);
    }
  };

  const removePrice = async (service: Service, item: Item) => {
    const pair = `${nameOf(service)} - ${nameOf(item)}`;
    const hasPrice = priceByCell.get(cellKey(service.id, item.id))?.isOffered;
    const question = hasPrice
      ? L(`تشيل سعر "${pair}"؟ مش هتظهر في الطلب الجديد.`, `Remove the price of "${pair}"? It won’t be orderable.`)
      : L(`تعلّم "${pair}" إنها مش متقدمة؟`, `Mark "${pair}" as not offered?`);
    if (!confirm(question)) return;
    try {
      setIsSaving(true);
      const response = await fetch('/api/pricing', { method: 'DELETE', headers, body: JSON.stringify({ serviceId: service.id, itemId: item.id }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      replaceRow(data);
      setEditingCell(null);
    } catch (error) {
      setCellError(error instanceof Error && error.message ? error.message : L('تعذّر الحفظ', 'Failed to save'));
    } finally {
      setIsSaving(false);
    }
  };

  const applyBulk = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!bulk) return;
    const parsed = validatePrice(bulk.price);
    if (!parsed.ok) return setBulkError(CATALOG_ERROR_MESSAGES[parsed.error][locale]);
    try {
      setIsSaving(true);
      setBulkError(null);
      const response = await fetch('/api/pricing/bulk', {
        method: 'POST',
        headers,
        body: JSON.stringify({ serviceId: bulk.service.id, price: parsed.price, categoryId: bulk.categoryId || null, onlyMissing: bulk.onlyMissing }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setNotice(L(`اتسعّر ${data.updated} صنف في ${nameOf(bulk.service)}.`, `${data.updated} items priced for ${nameOf(bulk.service)}.`));
      setBulk(null);
      await load();
    } catch (error) {
      setBulkError(error instanceof Error && error.message ? error.message : L('تعذّر الحفظ', 'Failed to save'));
    } finally {
      setIsSaving(false);
    }
  };

  const renderCell = (service: Service, item: Item) => {
    const key = cellKey(service.id, item.id);
    const row = priceByCell.get(key);
    const bothActive = service.isActive && item.isActive;

    if (editingCell === key) {
      return (
        <div className="flex flex-col items-center gap-1">
          <input
            autoFocus
            inputMode="decimal"
            value={draft}
            onChange={(e) => { setDraft(e.target.value); setCellError(null); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') savePrice(service.id, item.id);
              if (e.key === 'Escape') cancelEdit();
            }}
            aria-label={`${nameOf(service)} - ${nameOf(item)}`}
            className="w-24 rounded border border-blue-500 px-2 py-1 text-center text-sm outline-none focus:ring-2 focus:ring-blue-100"
          />
          <div className="flex gap-1">
            <button type="button" disabled={isSaving} onClick={() => savePrice(service.id, item.id)} className="rounded bg-blue-600 px-2 py-0.5 text-xs text-white hover:bg-blue-700" aria-label={L('حفظ', 'Save')}>✓</button>
            <button type="button" onClick={cancelEdit} className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-200" aria-label={L('إلغاء', 'Cancel')}>✕</button>
            {(row?.isOffered || !row) && (
              <button type="button" disabled={isSaving} onClick={() => removePrice(service, item)} className="rounded bg-red-50 px-2 py-0.5 text-xs text-red-700 hover:bg-red-100">
                {row ? L('شيل', 'Remove') : L('مش متقدمة', 'Not offered')}
              </button>
            )}
          </div>
          {cellError && <div className="max-w-[10rem] text-xs text-red-700">{cellError}</div>}
        </div>
      );
    }

    if (row?.isOffered) {
      return (
        <button type="button" onClick={() => startEdit(service.id, item.id)} className="rounded px-2 py-1 text-slate-800 hover:bg-blue-50 hover:text-blue-700">
          {formatCurrency(row.price, locale)}
        </button>
      );
    }
    if (!row && bothActive) {
      return (
        <button type="button" onClick={() => startEdit(service.id, item.id)} className="rounded border border-dashed border-amber-400 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100">
          + {L('سعّر', 'Price')}
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => startEdit(service.id, item.id)}
        title={row ? L('مش متقدمة. دوس علشان تسعّرها.', 'Not offered. Click to price it.') : undefined}
        className="rounded px-3 py-1 text-slate-400 hover:bg-slate-50"
      >
        —
      </button>
    );
  };

  return (
    <DashboardLayout>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-gray-800">{t('pricing.title')}</h1>
          {missing.length > 0 ? (
            <button
              type="button"
              onClick={() => setOnlyMissing((v) => !v)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${onlyMissing ? 'bg-amber-600 text-white' : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100'}`}
            >
              ⚠ {missing.length} {L('أسعار ناقصة', 'missing prices')}{onlyMissing ? ` · ${L('عرض الكل', 'show all')}` : ''}
            </button>
          ) : (
            !isLoading && <span className="rounded-lg bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-700">✓ {L('كل الأسعار متحددة', 'All prices set')}</span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {[{ id: 'all' as const, label: L('الكل', 'All') }, ...categories.filter((c) => c.isActive).map((c) => ({ id: c.id, label: nameOf(c) }))].map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setCategoryFilter(chip.id)}
              className={`rounded-lg px-3 py-1.5 text-sm ${categoryFilter === chip.id ? 'bg-slate-900 text-white' : 'border border-slate-300 text-slate-700 hover:bg-slate-50'}`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {pageError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{pageError}</div>}
        {notice && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}

        <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
          {isLoading ? (
            <div className="py-12 text-center text-gray-500">{t('common.loading')}</div>
          ) : columns.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">{L('مفيش أصناف هنا.', 'No items here.')}</div>
          ) : (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="sticky start-0 bg-slate-50 px-4 py-3 text-start text-xs font-medium text-slate-500">{t('pricing.service')} / {t('pricing.item')}</th>
                  {columns.map((item) => (
                    <th key={item.id} className={`min-w-[110px] px-3 py-3 text-center text-xs font-medium ${item.isActive ? 'text-slate-700' : 'text-slate-400'}`}>
                      <div>{nameOf(item)}{!item.isActive && ` (${L('موقوف', 'stopped')})`}</div>
                      <div className="font-normal text-slate-400">{categoryName(item.categoryId)}</div>
                    </th>
                  ))}
                  <th className="w-12" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((service) => (
                  <tr key={service.id} className={service.isActive ? '' : 'bg-slate-50/60 text-slate-400'}>
                    <td className="sticky start-0 bg-white px-4 py-3 font-medium">
                      {nameOf(service)}
                      {!service.isActive && <span className="ms-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-normal text-slate-500">{L('موقوفة', 'Stopped')}</span>}
                    </td>
                    {columns.map((item) => (
                      <td key={item.id} className="px-3 py-2 text-center">{renderCell(service, item)}</td>
                    ))}
                    <td className="px-2 text-center">
                      {service.isActive && (
                        <button
                          type="button"
                          onClick={() => { setBulk({ service, price: '', categoryId: categoryFilter === 'all' ? '' : String(categoryFilter), onlyMissing: true }); setBulkError(null); setNotice(null); }}
                          title={L('ملء سريع: سعر واحد لكل أصناف فئة', 'Quick fill: one price for a category')}
                          className="rounded px-2 py-1 text-slate-500 hover:bg-slate-100"
                          aria-label={L('ملء سريع', 'Quick fill')}
                        >
                          ⚡
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex flex-wrap gap-4 text-xs text-slate-500">
          <span><span className="rounded border border-dashed border-amber-400 bg-amber-50 px-2">+ {L('سعّر', 'Price')}</span> {L('سعر ناقص لخدمة وصنف شغالين', 'missing price for an active service and item')}</span>
          <span>— {L('مش متقدمة (اتشال سعرها، أو الخدمة أو الصنف موقوف)', 'not offered (removed, or the service/item is stopped)')}</span>
          <span>⚡ {L('ملء سريع لفئة كاملة', 'quick fill for a whole category')}</span>
          <span>{L('Enter للحفظ · Esc للإلغاء', 'Enter to save · Esc to cancel')}</span>
        </div>
      </div>

      {bulk && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => !isSaving && setBulk(null)}>
          <form onSubmit={applyBulk} role="dialog" aria-modal="true" className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-slate-900">{L('ملء سريع', 'Quick fill')} · {nameOf(bulk.service)}</h2>
            <div>
              <label htmlFor="bulk-category" className="mb-1 block text-sm font-medium text-slate-700">{L('الأصناف', 'Items')}</label>
              <select id="bulk-category" value={bulk.categoryId} onChange={(e) => setBulk({ ...bulk, categoryId: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <option value="">{L('كل الفئات', 'All categories')}</option>
                {categories.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{nameOf(c)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="bulk-price" className="mb-1 block text-sm font-medium text-slate-700">{L('السعر', 'Price')}</label>
              <input id="bulk-price" autoFocus inputMode="decimal" value={bulk.price} onChange={(e) => setBulk({ ...bulk, price: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            </div>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" className="mt-1" checked={bulk.onlyMissing} onChange={(e) => setBulk({ ...bulk, onlyMissing: e.target.checked })} />
              <span>
                {L('الأسعار الناقصة بس', 'Only missing prices')}
                <span className="block text-xs text-slate-500">{L('لو شلت العلامة، هيغيّر الأسعار الموجودة كمان ويرجّع المشالة.', 'Unticked, it also overwrites existing prices and re-offers removed ones.')}</span>
              </span>
            </label>
            {bulkError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{bulkError}</div>}
            <div className="flex gap-2">
              <button type="submit" disabled={isSaving} className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:bg-blue-300">{isSaving ? t('common.loading') : L('تطبيق', 'Apply')}</button>
              <button type="button" onClick={() => setBulk(null)} className="flex-1 rounded-lg bg-slate-100 px-4 py-2 text-slate-800 hover:bg-slate-200">{t('common.cancel')}</button>
            </div>
          </form>
        </div>
      )}
    </DashboardLayout>
  );
}
