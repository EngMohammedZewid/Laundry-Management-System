'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import DashboardLayout from '@/components/DashboardLayout';
import { useLocale } from '@/contexts/LocaleContext';
import { CATALOG_ERROR_MESSAGES, SERVICE_NAME_MAX, nameKey, validateBilingualNames } from '@/lib/catalog';

interface Service {
  id: number;
  nameEn: string;
  nameAr: string;
  descriptionEn: string | null;
  descriptionAr: string | null;
  isActive: boolean;
}

const emptyForm = { nameAr: '', nameEn: '', descriptionAr: '', descriptionEn: '', isActive: true };

export default function ServicesPage() {
  const { t, locale } = useLocale();
  const L = useCallback((ar: string, en: string) => (locale === 'ar' ? ar : en), [locale]);
  const [services, setServices] = useState<Service[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Service | 'new' | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const loadServices = useCallback(async () => {
    try {
      const response = await fetch('/api/services', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setServices(data);
    } catch (error) {
      setPageError(error instanceof Error && error.message ? error.message : L('تعذّر تحميل الخدمات', 'Failed to load services'));
    } finally {
      setIsLoading(false);
    }
  }, [L]);

  useEffect(() => {
    // Initial load; state is set once the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadServices();
  }, [loadServices]);

  const openNew = () => {
    setForm(emptyForm);
    setFormError(null);
    setEditing('new');
  };

  const openEdit = (service: Service) => {
    setForm({
      nameAr: service.nameAr,
      nameEn: service.nameEn,
      descriptionAr: service.descriptionAr || '',
      descriptionEn: service.descriptionEn || '',
      isActive: service.isActive,
    });
    setFormError(null);
    setEditing(service);
  };

  // Live hint while typing; the server makes the final check.
  const duplicate = useMemo(() => {
    const editingId = editing && editing !== 'new' ? editing.id : null;
    const ar = nameKey(form.nameAr);
    const en = nameKey(form.nameEn);
    return services.find((s) => s.id !== editingId && ((ar && nameKey(s.nameAr) === ar) || (en && nameKey(s.nameEn) === en))) ?? null;
  }, [editing, form.nameAr, form.nameEn, services]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const names = validateBilingualNames(form, SERVICE_NAME_MAX);
    if (!names.ok) {
      setFormError(CATALOG_ERROR_MESSAGES[names.error][locale]);
      return;
    }
    if (duplicate) {
      setFormError(`${CATALOG_ERROR_MESSAGES.DUPLICATE_NAME[locale]} (${locale === 'ar' ? duplicate.nameAr : duplicate.nameEn})`);
      return;
    }

    try {
      setIsSaving(true);
      setFormError(null);
      const isNew = editing === 'new';
      const response = await fetch(isNew ? '/api/services' : `/api/services/${(editing as Service).id}`, {
        method: isNew ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json', 'Accept-Language': locale },
        body: JSON.stringify(form),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setEditing(null);
      await loadServices();
    } catch (error) {
      setFormError(error instanceof Error && error.message ? error.message : L('تعذّر الحفظ', 'Failed to save'));
    } finally {
      setIsSaving(false);
    }
  };

  const toggleActive = async (service: Service) => {
    try {
      setPageError(null);
      const response = await fetch(`/api/services/${service.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Accept-Language': locale },
        body: JSON.stringify({ ...service, isActive: !service.isActive }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setServices((prev) => prev.map((s) => (s.id === service.id ? data : s)));
    } catch (error) {
      setPageError(error instanceof Error && error.message ? error.message : L('تعذّر الحفظ', 'Failed to save'));
    }
  };

  const inputClass = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200';

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-800">{t('services.title')}</h1>
            <p className="mt-1 text-sm text-slate-500">
              {L('الخدمة الموقوفة مش بتظهر في الطلب الجديد، وبتفضل في الطلبات القديمة.', 'A stopped service is hidden from new orders and kept on past ones.')}
            </p>
          </div>
          <button onClick={openNew} className="rounded-lg bg-blue-600 px-4 py-2 text-white transition-colors hover:bg-blue-700">
            + {t('services.addService')}
          </button>
        </div>

        {pageError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{pageError}</div>}

        {isLoading ? (
          <div className="py-12 text-center text-gray-500">{t('common.loading')}</div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {services.map((service) => (
              <div key={service.id} className={`rounded-xl border bg-white p-4 shadow-sm ${service.isActive ? 'border-slate-200' : 'border-dashed border-slate-300 opacity-70'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-slate-800">{locale === 'en' ? service.nameEn : service.nameAr}</h3>
                    <div className="text-xs text-slate-500">{locale === 'en' ? service.nameAr : service.nameEn}</div>
                  </div>
                  <span className={`rounded px-2 py-1 text-xs ${service.isActive ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-slate-600'}`}>
                    {service.isActive ? L('شغالة', 'Active') : L('موقوفة', 'Stopped')}
                  </span>
                </div>
                {(locale === 'en' ? service.descriptionEn : service.descriptionAr) && (
                  <p className="mt-2 text-sm text-slate-600">{locale === 'en' ? service.descriptionEn : service.descriptionAr}</p>
                )}
                <div className="mt-4 flex gap-4 text-sm">
                  <button type="button" onClick={() => openEdit(service)} className="font-medium text-blue-600 hover:underline">{t('common.edit')}</button>
                  <button type="button" onClick={() => toggleActive(service)} className={`font-medium hover:underline ${service.isActive ? 'text-amber-700' : 'text-emerald-700'}`}>
                    {service.isActive ? L('إيقاف', 'Stop') : L('تشغيل', 'Reactivate')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => !isSaving && setEditing(null)}>
          <form onSubmit={save} role="dialog" aria-modal="true" className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-slate-900">{editing === 'new' ? t('services.addService') : L('تعديل الخدمة', 'Edit service')}</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="svc-ar" className="mb-1 block text-sm font-medium text-slate-700">{L('الاسم بالعربي', 'Arabic name')} *</label>
                <input id="svc-ar" value={form.nameAr} maxLength={SERVICE_NAME_MAX} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} className={inputClass} dir="rtl" />
              </div>
              <div>
                <label htmlFor="svc-en" className="mb-1 block text-sm font-medium text-slate-700">{L('الاسم بالإنجليزي', 'English name')} *</label>
                <input id="svc-en" value={form.nameEn} maxLength={SERVICE_NAME_MAX} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} className={inputClass} dir="ltr" />
              </div>
            </div>
            {duplicate && (
              <p className="text-xs text-amber-700">
                ⚠ {L('فيه خدمة بنفس الاسم', 'A service with this name exists')}: {locale === 'ar' ? duplicate.nameAr : duplicate.nameEn}
              </p>
            )}
            <div>
              <label htmlFor="svc-dar" className="mb-1 block text-sm font-medium text-slate-700">{L('الوصف بالعربي', 'Arabic description')}</label>
              <textarea id="svc-dar" rows={2} value={form.descriptionAr} onChange={(e) => setForm({ ...form, descriptionAr: e.target.value })} className={inputClass} dir="rtl" />
            </div>
            <div>
              <label htmlFor="svc-den" className="mb-1 block text-sm font-medium text-slate-700">{L('الوصف بالإنجليزي', 'English description')}</label>
              <textarea id="svc-den" rows={2} value={form.descriptionEn} onChange={(e) => setForm({ ...form, descriptionEn: e.target.value })} className={inputClass} dir="ltr" />
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
              {L('الخدمة شغالة', 'Service is active')}
            </label>
            {formError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</div>}
            <div className="flex gap-2 pt-2">
              <button type="submit" disabled={isSaving} className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:bg-blue-300">
                {isSaving ? t('common.loading') : t('common.save')}
              </button>
              <button type="button" onClick={() => setEditing(null)} className="flex-1 rounded-lg bg-slate-100 px-4 py-2 text-slate-800 hover:bg-slate-200">
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </div>
      )}
    </DashboardLayout>
  );
}
