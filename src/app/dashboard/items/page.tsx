'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import DashboardLayout from '@/components/DashboardLayout';
import { useLocale } from '@/contexts/LocaleContext';
import {
  CATALOG_ERROR_MESSAGES,
  CATEGORY_NAME_MAX,
  ITEM_NAME_MAX,
  nameKey,
  validateBilingualNames,
  validatePrice,
} from '@/lib/catalog';

interface Item {
  id: number;
  nameEn: string;
  nameAr: string;
  categoryId: number | null;
  isActive: boolean;
}

interface Category {
  id: number;
  nameAr: string;
  nameEn: string;
  isActive: boolean;
  itemCount: number;
}

interface Service {
  id: number;
  nameAr: string;
  nameEn: string;
  isActive: boolean;
}

const emptyItemForm = { nameAr: '', nameEn: '', categoryId: '', isActive: true };

export default function ItemsPage() {
  const { t, locale } = useLocale();
  const L = useCallback((ar: string, en: string) => (locale === 'ar' ? ar : en), [locale]);
  const headers = { 'Content-Type': 'application/json', 'Accept-Language': locale };
  const nameOf = (entry: { nameAr: string; nameEn: string }) => (locale === 'en' ? entry.nameEn : entry.nameAr);

  const [items, setItems] = useState<Item[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  const [editingItem, setEditingItem] = useState<Item | 'new' | null>(null);
  const [itemForm, setItemForm] = useState(emptyItemForm);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [itemError, setItemError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Category dialog: a new category, or renaming/stopping an existing one.
  const [editingCategory, setEditingCategory] = useState<Category | 'new' | null>(null);
  const [categoryForm, setCategoryForm] = useState({ nameAr: '', nameEn: '', isActive: true });
  const [categoryError, setCategoryError] = useState<string | null>(null);
  // When the category dialog was opened from the item dialog, select the new category there.
  const [categoryForItem, setCategoryForItem] = useState(false);

  const load = useCallback(async () => {
    try {
      const [itemsRes, categoriesRes, servicesRes] = await Promise.all([
        fetch('/api/items', { cache: 'no-store' }),
        fetch('/api/categories', { cache: 'no-store' }),
        fetch('/api/services', { cache: 'no-store' }),
      ]);
      const [itemsData, categoriesData, servicesData] = await Promise.all([itemsRes.json(), categoriesRes.json(), servicesRes.json()]);
      if (!itemsRes.ok || !categoriesRes.ok || !servicesRes.ok) throw new Error(itemsData.error || categoriesData.error || servicesData.error);
      setItems(itemsData);
      setCategories(categoriesData);
      setServices(servicesData);
    } catch (error) {
      setPageError(error instanceof Error && error.message ? error.message : L('تعذّر تحميل الأصناف', 'Failed to load items'));
    } finally {
      setIsLoading(false);
    }
  }, [L]);

  useEffect(() => {
    // Initial load; state is set once the requests resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const groups = useMemo(() => {
    const byCategory = categories.map((category) => ({
      key: String(category.id),
      category,
      items: items.filter((item) => item.categoryId === category.id),
    }));
    const uncategorized = items.filter((item) => !categories.some((c) => c.id === item.categoryId));
    return [
      ...byCategory.filter((group) => group.items.length > 0 || group.category.isActive),
      ...(uncategorized.length ? [{ key: 'none', category: null, items: uncategorized }] : []),
    ];
  }, [categories, items]);

  const activeServices = services.filter((s) => s.isActive);

  const openNewItem = (categoryId?: number) => {
    setItemForm({ ...emptyItemForm, categoryId: categoryId ? String(categoryId) : '' });
    setPrices({});
    setItemError(null);
    setEditingItem('new');
  };

  const openEditItem = (item: Item) => {
    setItemForm({ nameAr: item.nameAr, nameEn: item.nameEn, categoryId: item.categoryId ? String(item.categoryId) : '', isActive: item.isActive });
    setItemError(null);
    setEditingItem(item);
  };

  // Same name in the same category (the server applies the same rule).
  const duplicateItem = useMemo(() => {
    if (!editingItem || !itemForm.categoryId) return null;
    const editingId = editingItem !== 'new' ? editingItem.id : null;
    const ar = nameKey(itemForm.nameAr);
    const en = nameKey(itemForm.nameEn);
    return items.find((i) => i.id !== editingId && String(i.categoryId) === itemForm.categoryId
      && ((ar && nameKey(i.nameAr) === ar) || (en && nameKey(i.nameEn) === en))) ?? null;
  }, [editingItem, itemForm, items]);

  const saveItem = async (event: React.FormEvent) => {
    event.preventDefault();
    const names = validateBilingualNames(itemForm, ITEM_NAME_MAX);
    if (!names.ok) return setItemError(CATALOG_ERROR_MESSAGES[names.error][locale]);
    if (!itemForm.categoryId) return setItemError(CATALOG_ERROR_MESSAGES.CATEGORY_REQUIRED[locale]);
    if (duplicateItem) return setItemError(`${CATALOG_ERROR_MESSAGES.DUPLICATE_NAME[locale]} (${nameOf(duplicateItem)})`);

    const isNew = editingItem === 'new';
    if (isNew) {
      for (const service of activeServices) {
        const raw = prices[service.id];
        if (raw && raw.trim()) {
          const parsed = validatePrice(raw);
          if (!parsed.ok) return setItemError(`${nameOf(service)}: ${CATALOG_ERROR_MESSAGES[parsed.error][locale]}`);
        }
      }
    }

    try {
      setIsSaving(true);
      setItemError(null);
      const response = await fetch(isNew ? '/api/items' : `/api/items/${(editingItem as Item).id}`, {
        method: isNew ? 'POST' : 'PUT',
        headers,
        body: JSON.stringify({ ...itemForm, categoryId: Number(itemForm.categoryId), ...(isNew ? { prices } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setEditingItem(null);
      await load();
    } catch (error) {
      setItemError(error instanceof Error && error.message ? error.message : L('تعذّر الحفظ', 'Failed to save'));
    } finally {
      setIsSaving(false);
    }
  };

  const toggleItem = async (item: Item) => {
    try {
      setPageError(null);
      const response = await fetch(`/api/items/${item.id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ ...item, isActive: !item.isActive }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setItems((prev) => prev.map((i) => (i.id === item.id ? data : i)));
    } catch (error) {
      setPageError(error instanceof Error && error.message ? error.message : L('تعذّر الحفظ', 'Failed to save'));
    }
  };

  const openCategory = (category: Category | 'new', fromItem = false) => {
    setCategoryForm(category === 'new' ? { nameAr: '', nameEn: '', isActive: true } : { nameAr: category.nameAr, nameEn: category.nameEn, isActive: category.isActive });
    setCategoryError(null);
    setCategoryForItem(fromItem);
    setEditingCategory(category);
  };

  const saveCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const names = validateBilingualNames(categoryForm, CATEGORY_NAME_MAX);
    if (!names.ok) return setCategoryError(CATALOG_ERROR_MESSAGES[names.error][locale]);

    try {
      setIsSaving(true);
      setCategoryError(null);
      const isNew = editingCategory === 'new';
      const response = await fetch(isNew ? '/api/categories' : `/api/categories/${(editingCategory as Category).id}`, {
        method: isNew ? 'POST' : 'PUT',
        headers,
        body: JSON.stringify(categoryForm),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setEditingCategory(null);
      await load();
      if (isNew && categoryForItem) setItemForm((prev) => ({ ...prev, categoryId: String(data.id) }));
    } catch (error) {
      setCategoryError(error instanceof Error && error.message ? error.message : L('تعذّر الحفظ', 'Failed to save'));
    } finally {
      setIsSaving(false);
    }
  };

  const inputClass = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200';

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-gray-800">{t('items.title')}</h1>
          <div className="flex gap-2">
            <button onClick={() => openCategory('new')} className="rounded-lg border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">
              + {L('فئة جديدة', 'New category')}
            </button>
            <button onClick={() => openNewItem()} className="rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700">
              + {t('items.addItem')}
            </button>
          </div>
        </div>

        {pageError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{pageError}</div>}

        {isLoading ? (
          <div className="py-12 text-center text-gray-500">{t('common.loading')}</div>
        ) : (
          groups.map((group) => (
            <section key={group.key} className={`rounded-xl bg-white p-5 shadow-sm ${group.category && !group.category.isActive ? 'opacity-70' : ''}`}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-semibold text-slate-800">
                    {group.category ? nameOf(group.category) : L('غير مصنف', 'Uncategorized')}
                  </h2>
                  {group.category && <span className="text-xs text-slate-500">{locale === 'en' ? group.category.nameAr : group.category.nameEn}</span>}
                  {group.category && !group.category.isActive && <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{L('موقوفة', 'Stopped')}</span>}
                </div>
                {group.category && (
                  <div className="flex gap-3 text-sm">
                    {group.category.isActive && (
                      <button type="button" onClick={() => openNewItem(group.category!.id)} className="font-medium text-blue-600 hover:underline">+ {L('صنف في الفئة دي', 'Item in this category')}</button>
                    )}
                    <button type="button" onClick={() => openCategory(group.category!)} className="font-medium text-slate-600 hover:underline">{L('تعديل الفئة', 'Edit category')}</button>
                  </div>
                )}
              </div>
              {group.items.length === 0 ? (
                <p className="text-sm text-slate-500">{L('مفيش أصناف في الفئة دي لسه.', 'No items in this category yet.')}</p>
              ) : (
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
                  {group.items.map((item) => (
                    <div key={item.id} className={`rounded-lg border p-3 text-center ${item.isActive ? 'border-slate-200' : 'border-dashed border-slate-300 bg-slate-50'}`}>
                      <div className={`text-sm font-medium ${item.isActive ? 'text-slate-800' : 'text-slate-500'}`}>{nameOf(item)}</div>
                      <div className="text-xs text-slate-400">{locale === 'en' ? item.nameAr : item.nameEn}</div>
                      {!item.isActive && <div className="mt-1 text-xs text-slate-500">{L('موقوف', 'Stopped')}</div>}
                      <div className="mt-3 flex justify-center gap-3 text-xs">
                        <button type="button" onClick={() => openEditItem(item)} className="text-blue-600 hover:underline">{t('common.edit')}</button>
                        <button type="button" onClick={() => toggleItem(item)} className={item.isActive ? 'text-amber-700 hover:underline' : 'text-emerald-700 hover:underline'}>
                          {item.isActive ? L('إيقاف', 'Stop') : L('تشغيل', 'Reactivate')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))
        )}
      </div>

      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => !isSaving && setEditingItem(null)}>
          <form onSubmit={saveItem} role="dialog" aria-modal="true" className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-slate-900">{editingItem === 'new' ? t('items.addItem') : L('تعديل الصنف', 'Edit item')}</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="item-ar" className="mb-1 block text-sm font-medium text-slate-700">{L('الاسم بالعربي', 'Arabic name')} *</label>
                <input id="item-ar" value={itemForm.nameAr} maxLength={ITEM_NAME_MAX} onChange={(e) => setItemForm({ ...itemForm, nameAr: e.target.value })} className={inputClass} dir="rtl" />
              </div>
              <div>
                <label htmlFor="item-en" className="mb-1 block text-sm font-medium text-slate-700">{L('الاسم بالإنجليزي', 'English name')} *</label>
                <input id="item-en" value={itemForm.nameEn} maxLength={ITEM_NAME_MAX} onChange={(e) => setItemForm({ ...itemForm, nameEn: e.target.value })} className={inputClass} dir="ltr" />
              </div>
            </div>
            {duplicateItem && (
              <p className="text-xs text-amber-700">⚠ {L('فيه صنف بنفس الاسم في الفئة دي', 'An item with this name exists in this category')}: {nameOf(duplicateItem)}</p>
            )}

            <div>
              <label htmlFor="item-category" className="mb-1 block text-sm font-medium text-slate-700">{L('الفئة', 'Category')} *</label>
              <div className="flex gap-2">
                <select id="item-category" value={itemForm.categoryId} onChange={(e) => setItemForm({ ...itemForm, categoryId: e.target.value })} className={inputClass}>
                  <option value="">{L('اختار الفئة', 'Choose a category')}</option>
                  {categories.filter((c) => c.isActive || String(c.id) === itemForm.categoryId).map((c) => (
                    <option key={c.id} value={c.id}>{c.nameAr} / {c.nameEn}</option>
                  ))}
                </select>
                <button type="button" onClick={() => openCategory('new', true)} className="whitespace-nowrap rounded-lg border border-slate-300 px-3 text-sm text-slate-700 hover:bg-slate-50">
                  + {L('فئة جديدة', 'New')}
                </button>
              </div>
            </div>

            {editingItem === 'new' ? (
              <div>
                <div className="mb-2 text-sm font-semibold text-slate-800">{L('الأسعار لكل خدمة', 'Price per service')}</div>
                <div className="grid grid-cols-[1fr_7rem] items-center gap-x-3 gap-y-2 text-sm">
                  {activeServices.map((service) => (
                    <div key={service.id} className="contents">
                      <label htmlFor={`price-${service.id}`} className="text-slate-700">{nameOf(service)}</label>
                      <input
                        id={`price-${service.id}`}
                        inputMode="decimal"
                        value={prices[service.id] ?? ''}
                        onChange={(e) => setPrices((prev) => ({ ...prev, [service.id]: e.target.value }))}
                        placeholder={L('مش متقدمة', 'Not offered')}
                        className="w-28 rounded-lg border border-slate-200 px-2 py-1.5 text-center outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                      />
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-xs text-slate-500">{L('اللي تسيبه فاضي مش هيظهر للصنف ده في الطلب الجديد. الخدمات الموقوفة مش ظاهرة هنا.', 'Leave a price empty if the service isn’t offered for this item. Stopped services aren’t listed.')}</p>
              </div>
            ) : (
              <>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={itemForm.isActive} onChange={(e) => setItemForm({ ...itemForm, isActive: e.target.checked })} />
                  {L('الصنف شغال', 'Item is active')}
                </label>
                <p className="text-xs text-slate-500">
                  {L('الأسعار بتتعدّل من', 'Prices are edited on the')} <Link href="/dashboard/pricing" className="text-blue-600 hover:underline">{L('صفحة الأسعار', 'pricing page')}</Link>.
                </p>
              </>
            )}

            {itemError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{itemError}</div>}
            <div className="flex gap-2 pt-2">
              <button type="submit" disabled={isSaving} className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:bg-blue-300">
                {isSaving ? t('common.loading') : editingItem === 'new' ? L('حفظ الصنف والأسعار', 'Save item and prices') : t('common.save')}
              </button>
              <button type="button" onClick={() => setEditingItem(null)} className="flex-1 rounded-lg bg-slate-100 px-4 py-2 text-slate-800 hover:bg-slate-200">{t('common.cancel')}</button>
            </div>
          </form>
        </div>
      )}

      {editingCategory && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4" onClick={() => !isSaving && setEditingCategory(null)}>
          <form onSubmit={saveCategory} role="dialog" aria-modal="true" className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-slate-900">{editingCategory === 'new' ? L('فئة جديدة', 'New category') : L('تعديل الفئة', 'Edit category')}</h2>
            <div>
              <label htmlFor="cat-ar" className="mb-1 block text-sm font-medium text-slate-700">{L('الاسم بالعربي', 'Arabic name')} *</label>
              <input id="cat-ar" autoFocus value={categoryForm.nameAr} maxLength={CATEGORY_NAME_MAX} onChange={(e) => setCategoryForm({ ...categoryForm, nameAr: e.target.value })} className={inputClass} dir="rtl" placeholder="أطفال" />
            </div>
            <div>
              <label htmlFor="cat-en" className="mb-1 block text-sm font-medium text-slate-700">{L('الاسم بالإنجليزي', 'English name')} *</label>
              <input id="cat-en" value={categoryForm.nameEn} maxLength={CATEGORY_NAME_MAX} onChange={(e) => setCategoryForm({ ...categoryForm, nameEn: e.target.value })} className={inputClass} dir="ltr" placeholder="Kids" />
            </div>
            {editingCategory !== 'new' && (
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={categoryForm.isActive} onChange={(e) => setCategoryForm({ ...categoryForm, isActive: e.target.checked })} />
                {L('الفئة شغالة (الموقوفة مش بتظهر عند إضافة صنف)', 'Category is active (stopped ones aren’t offered for new items)')}
              </label>
            )}
            {categoryError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{categoryError}</div>}
            <div className="flex gap-2">
              <button type="submit" disabled={isSaving} className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:bg-blue-300">{isSaving ? t('common.loading') : t('common.save')}</button>
              <button type="button" onClick={() => setEditingCategory(null)} className="flex-1 rounded-lg bg-slate-100 px-4 py-2 text-slate-800 hover:bg-slate-200">{t('common.cancel')}</button>
            </div>
          </form>
        </div>
      )}
    </DashboardLayout>
  );
}
