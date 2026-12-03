'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { formatCurrency, formatDate } from '@/lib/utils';
import { CUSTOMER_ERROR_MESSAGES, normalizeEgyptianMobile, toAsciiDigits, validateCustomerInput } from '@/lib/customer-validation';

interface Customer {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
}

interface Service {
  id: number;
  nameEn: string;
  nameAr: string;
  isActive: boolean;
}

interface Item {
  id: number;
  nameEn: string;
  nameAr: string;
  categoryEn: string | null;
  categoryAr: string | null;
  isActive: boolean;
}

interface OrderItem {
  serviceId: number;
  itemId: number;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  notes: string;
}

interface Worker {
  id: number;
  name: string;
}

interface ReceiptPreviewData {
  order: any;
  customer: any;
  items: any[];
  invoice: any | null;
}

export default function NewOrderPage() {
  const { t, locale } = useLocale();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const router = useRouter();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [pricing, setPricing] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // Whether the cash drawer is open; null until known (or when this user has no POS access).
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isReceiptPreviewOpen, setIsReceiptPreviewOpen] = useState(false);
  const [isReceiptPreviewLoading, setIsReceiptPreviewLoading] = useState(false);
  const [receiptPreviewData, setReceiptPreviewData] = useState<ReceiptPreviewData | null>(null);

  const [formData, setFormData] = useState({
    customerId: '',
    deliveryMethod: 'pickup' as 'pickup' | 'delivery',
    deliveryAddress: '',
    notes: '',
    discount: '0',
    deliveryFee: '0',
    workerId: '',
    predictedDeliveryDate: '',
    paymentMethod: 'cash',
    paymentAccount: '',
    paymentSubType: 'pay_now',
    downPaymentAmount: '0',
  });

  const [orderItems, setOrderItems] = useState<OrderItem[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  // Raw text of a unit-price input while an admin is typing in it, keyed by row index.
  const [priceDrafts, setPriceDrafts] = useState<Record<number, string>>({});
  const [customerForm, setCustomerForm] = useState({ name: '', phone: '' });
  const [isCreatingCustomer, setIsCreatingCustomer] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [customerMessage, setCustomerMessage] = useState<string | null>(null);
  // Customers offered for the user to pick when the search isn't one exact number.
  const [customerMatches, setCustomerMatches] = useState<Customer[]>([]);
  // A full, valid number that no customer has: offered as "add as new customer".
  const [unknownPhone, setUnknownPhone] = useState<string | null>(null);
  const [quickAddError, setQuickAddError] = useState<{ message: string; existing?: Customer } | null>(null);
  // Customer id the search picked automatically, so a later search can undo only its own pick.
  const searchSelectedIdRef = useRef<string | null>(null);
  // Set right after quick add, so the search for the new number doesn't overwrite the "created" message.
  const skipLookupRef = useRef<string | null>(null);
  const [currentItem, setCurrentItem] = useState({
    serviceId: '',
    category: 'all',
  });

  const hasServicePrice = (serviceId: number, itemId: number) => {
    return pricing.some((priceEntry) => priceEntry.serviceId === serviceId && priceEntry.itemId === itemId);
  };

  const getCategoryKey = (item: Item) => {
    return (item.categoryEn && item.categoryEn.trim()) || (item.categoryAr && item.categoryAr.trim()) || 'uncategorized';
  };

  const formatCategoryLabel = (categoryEn?: string | null, categoryAr?: string | null) => {
    const en = categoryEn?.trim() || categoryAr?.trim() || 'Uncategorized';
    const ar = categoryAr?.trim() || categoryEn?.trim() || 'غير مصنف';

    if (locale === 'ar') {
      return `${ar} / ${en}`;
    }

    return `${en} / ${ar}`;
  };

  const availableCategories = (() => {
    const options = [{ value: 'all', label: locale === 'en' ? 'All / الكل' : 'الكل / All' }];

    if (!currentItem.serviceId) {
      return options;
    }

    const serviceId = Number(currentItem.serviceId);
    const categories = new Map<string, string>();

    items.forEach((item) => {
      if (!hasServicePrice(serviceId, item.id)) return;

      const key = getCategoryKey(item);
      if (categories.has(key)) return;

      categories.set(key, formatCategoryLabel(item.categoryEn, item.categoryAr));
    });

    Array.from(categories.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([value, label]) => {
        options.push({ value, label });
      });

    return options;
  })();

  const availableItems = (() => {
    if (!currentItem.serviceId) return [];

    const serviceId = Number(currentItem.serviceId);

    return items.filter((item) => {
      if (!hasServicePrice(serviceId, item.id)) return false;
      if (!currentItem.category || currentItem.category === 'all') return true;
      return getCategoryKey(item) === currentItem.category;
    });
  })();

  const normalizedItemSearch = itemSearch.trim().toLowerCase();
  const visibleItems = availableItems.filter((item) => {
    const name = locale === 'en' ? item.nameEn : item.nameAr;
    return name.toLowerCase().includes(normalizedItemSearch);
  });

  useEffect(() => {
    Promise.all([
      fetch('/api/customers').then(r => r.json()),
      fetch('/api/services?active=true').then(r => r.json()),
      fetch('/api/items?active=true').then(r => r.json()),
      fetch('/api/pricing').then(r => r.json()),
      fetch('/api/workers').then(r => r.json()),
    ]).then(([customersData, servicesData, itemsData, pricingData, workersData]) => {
      setCustomers(customersData);
      setServices(servicesData);
      setItems(itemsData);
      setPricing(pricingData);
      setWorkers(workersData);
      setIsLoading(false);
    }).catch(err => {
      console.error('Failed to load data:', err);
      setIsLoading(false);
    });

  }, []);

  // Cash taken now needs an open drawer: check up front instead of failing on submit, and
  // again when the window regains focus (e.g. after opening the drawer in another tab).
  useEffect(() => {
    const checkDrawer = () => {
      fetch('/api/pos/sessions')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => setIsDrawerOpen(data ? !!data.session : null))
        .catch(() => setIsDrawerOpen(null));
    };
    checkDrawer();
    window.addEventListener('focus', checkDrawer);
    return () => window.removeEventListener('focus', checkDrawer);
  }, []);

  const selectCustomerFromSearch = (customer: Customer) => {
    setCustomers((prev) => (prev.some((entry) => entry.id === customer.id) ? prev : [customer, ...prev]));
    setFormData((prev) => ({ ...prev, customerId: String(customer.id) }));
    searchSelectedIdRef.current = String(customer.id);
    setCustomerMatches([]);
    setUnknownPhone(null);
    setCustomerMessage(locale === 'ar' ? `تم اختيار العميل: ${customer.name}` : `Selected ${customer.name}`);
  };

  // Undo a selection the search made earlier, never one the user picked from the list.
  const clearSearchSelection = () => {
    if (searchSelectedIdRef.current) {
      const pickedBySearch = searchSelectedIdRef.current;
      setFormData((prev) => (prev.customerId === pickedBySearch ? { ...prev, customerId: '' } : prev));
      searchSelectedIdRef.current = null;
    }
  };

  useEffect(() => {
    const query = customerSearch.trim();
    // An emptied search box is reset in its onChange handler.
    if (!query) {
      return;
    }
    if (skipLookupRef.current === query) {
      skipLookupRef.current = null;
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const exactPhone = normalizeEgyptianMobile(query);

        // A complete number: select only an exact match, never a partial one.
        if (exactPhone) {
          const response = await fetch(`/api/customers?phone=${encodeURIComponent(exactPhone)}`);
          if (!response.ok) throw new Error('lookup failed');
          const found: Customer[] = await response.json();
          if (cancelled) return;

          if (found.length === 1) {
            selectCustomerFromSearch(found[0]);
          } else if (found.length > 1) {
            clearSearchSelection();
            setUnknownPhone(null);
            setCustomerMatches(found);
            setCustomerMessage(locale === 'ar' ? 'الرقم ده مسجّل لأكتر من عميل، اختار العميل الصح:' : 'This number belongs to more than one customer, pick one:');
          } else {
            clearSearchSelection();
            setCustomerMatches([]);
            setUnknownPhone(exactPhone);
            setCustomerMessage(locale === 'ar' ? 'مفيش عميل بالرقم ده.' : 'No customer has this number.');
          }
          return;
        }

        // Still typing: suggest, but let the user choose.
        clearSearchSelection();
        setUnknownPhone(null);
        if (query.length < 3) {
          setCustomerMatches([]);
          setCustomerMessage(null);
          return;
        }

        const response = await fetch(`/api/customers?search=${encodeURIComponent(toAsciiDigits(query))}`);
        if (!response.ok) throw new Error('search failed');
        const results: Customer[] = await response.json();
        if (cancelled) return;

        setCustomerMatches(results.slice(0, 5));
        setCustomerMessage(results.length > 0
          ? (locale === 'ar' ? 'اختار العميل من القايمة، أو كمّل كتابة الرقم:' : 'Pick a customer, or finish typing the number:')
          : (locale === 'ar' ? 'مفيش عميل مطابق.' : 'No matching customer.'));
      } catch {
        if (!cancelled) {
          setCustomerMatches([]);
          setCustomerMessage(locale === 'ar' ? 'تعذر البحث عن العملاء الآن.' : 'Unable to search customers right now.');
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // selectCustomerFromSearch / clearSearchSelection only use setters and refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerSearch, locale]);

  const openQuickAdd = (phone?: string) => {
    setQuickAddError(null);
    setCustomerForm((prev) => ({ name: prev.name, phone: phone ?? prev.phone }));
    setIsQuickAddOpen(true);
  };

  useEffect(() => {
    if (!isQuickAddOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsQuickAddOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isQuickAddOpen]);

  const handleCreateCustomer = async () => {
    // Same rules as the server, so mistakes show up instantly inside the dialog.
    const validation = validateCustomerInput(customerForm);
    if (!validation.ok) {
      setQuickAddError({ message: CUSTOMER_ERROR_MESSAGES[validation.error][locale] });
      return;
    }

    setIsCreatingCustomer(true);
    setQuickAddError(null);
    try {
      const response = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept-Language': locale },
        body: JSON.stringify(validation.value),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setQuickAddError({
          message: data.error || (locale === 'ar' ? 'فشل إنشاء العميل.' : 'Failed to create customer.'),
          existing: data.code === 'DUPLICATE_PHONE' ? data.existingCustomer : undefined,
        });
        return;
      }

      const newCustomer: Customer = data;
      selectCustomerFromSearch(newCustomer);
      skipLookupRef.current = newCustomer.phone || '';
      setCustomerSearch(newCustomer.phone || '');
      setCustomerForm({ name: '', phone: '' });
      setCustomerMessage(locale === 'ar' ? `تم إنشاء العميل ${newCustomer.name} واختياره.` : `Customer ${newCustomer.name} created and selected.`);
      setIsQuickAddOpen(false);
    } catch (error) {
      console.error('Failed to create customer:', error);
      setQuickAddError({ message: locale === 'ar' ? 'فشل إنشاء العميل.' : 'Failed to create customer.' });
    } finally {
      setIsCreatingCustomer(false);
    }
  };

  const pickExistingCustomer = (customer: Customer) => {
    selectCustomerFromSearch(customer);
    skipLookupRef.current = customer.phone || '';
    setCustomerSearch(customer.phone || '');
    setCustomerForm({ name: '', phone: '' });
    setQuickAddError(null);
    setIsQuickAddOpen(false);
  };

  const getPrice = (serviceId: number, itemId: number): number => {
    const priceEntry = pricing.find(p => p.serviceId === serviceId && p.itemId === itemId);
    return priceEntry ? parseFloat(priceEntry.price) : 0;
  };

  const updateOrderItem = (index: number, updates: Partial<OrderItem>) => {
    setOrderItems((prev) => prev.map((item, itemIndex) => {
      if (itemIndex !== index) {
        return item;
      }

      const nextQuantity = updates.quantity ?? item.quantity;
      const nextUnitPrice = updates.unitPrice ?? item.unitPrice;

      return {
        ...item,
        ...updates,
        quantity: nextQuantity,
        unitPrice: nextUnitPrice,
        totalPrice: nextQuantity * nextUnitPrice,
      };
    }));
  };

  const addSelectedItem = (serviceId: number, itemId: number) => {
    const unitPrice = getPrice(serviceId, itemId);

    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      return;
    }

    setOrderItems((prev) => {
      const existingIndex = prev.findIndex((entry) => entry.serviceId === serviceId && entry.itemId === itemId);

      if (existingIndex >= 0) {
        return prev.map((entry, index) => {
          if (index !== existingIndex) {
            return entry;
          }

          const nextQuantity = entry.quantity + 1;
          return {
            ...entry,
            quantity: nextQuantity,
            totalPrice: entry.unitPrice * nextQuantity,
          };
        });
      }

      return [
        ...prev,
        {
          serviceId,
          itemId,
          quantity: 1,
          unitPrice,
          totalPrice: unitPrice,
          notes: '',
        },
      ];
    });
  };

  const updateOrderItemQuantity = (index: number, delta: number) => {
    setOrderItems((prev) => prev.map((item, itemIndex) => {
      if (itemIndex !== index) {
        return item;
      }

      const nextQuantity = item.quantity + delta;
      if (nextQuantity < 1) {
        return item;
      }

      return {
        ...item,
        quantity: nextQuantity,
        totalPrice: item.unitPrice * nextQuantity,
      };
    }));
  };

  const updateOrderItemUnitPrice = (index: number, rawValue: string) => {
    if (!isAdmin) {
      return;
    }

    // Keep what the admin typed, even an empty or half-typed value, so clearing the
    // field to type a new price doesn't turn the price into 0 along the way.
    setPriceDrafts((prev) => ({ ...prev, [index]: rawValue }));

    if (rawValue.trim() === '') {
      return;
    }

    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return;
    }

    updateOrderItem(index, { unitPrice: parsed });
  };

  const commitOrderItemUnitPrice = (index: number) => {
    // On blur, drop the draft so the input shows the last valid price again.
    setPriceDrafts((prev) => {
      const next = { ...prev };
      delete next[index];
      return next;
    });
  };

  const removeItem = (index: number) => {
    setOrderItems(orderItems.filter((_, i) => i !== index));
    // Drafts are keyed by row index, which shifts after a removal.
    setPriceDrafts({});
  };

  const calculateSubtotal = () => {
    return orderItems.reduce((sum, item) => sum + item.totalPrice, 0);
  };

  const calculateDiscount = () => {
    const subtotal = calculateSubtotal();
    const discount = Number(formData.discount || 0);
    return Math.max(0, Math.min(discount, subtotal));
  };

  const isDeliverySelected = formData.deliveryMethod === 'delivery';

  // The fee and address only apply to delivery orders. Their values stay in the form
  // when switching to pickup, but are not counted or sent.
  const calculateDeliveryFee = () => {
    return isDeliverySelected ? Number(formData.deliveryFee || 0) : 0;
  };

  const calculateTotal = () => {
    const subtotal = calculateSubtotal();
    const discount = calculateDiscount();
    const deliveryFee = calculateDeliveryFee();
    return subtotal - discount + deliveryFee;
  };

  const loadReceiptPreviewData = async (orderId: number, fallbackInvoice: any | null = null) => {
    setIsReceiptPreviewLoading(true);

    try {
      const [orderResponse, invoiceResponse] = await Promise.all([
        fetch(`/api/orders/${orderId}`),
        fetch(`/api/invoices?orderId=${orderId}`),
      ]);

      if (!orderResponse.ok) {
        const data = await orderResponse.json().catch(() => null);
        throw new Error(data?.error || (locale === 'ar' ? 'تعذر تحميل بيانات الطلب للإيصال' : 'Failed to load order data for receipt'));
      }

      if (!invoiceResponse.ok) {
        const data = await invoiceResponse.json().catch(() => null);
        throw new Error(data?.error || (locale === 'ar' ? 'تعذر تحميل بيانات الفاتورة للإيصال' : 'Failed to load invoice data for receipt'));
      }

      const orderDetails = await orderResponse.json();
      const invoiceRows = await invoiceResponse.json();
      const latestInvoice = Array.isArray(invoiceRows) && invoiceRows.length > 0 ? (invoiceRows[0]?.invoice ?? null) : null;

      setReceiptPreviewData({
        order: orderDetails.order,
        customer: orderDetails.customer,
        items: orderDetails.items || [],
        invoice: latestInvoice || fallbackInvoice || null,
      });
    } finally {
      setIsReceiptPreviewLoading(false);
    }
  };

  const handleCloseReceiptPreview = () => {
    setIsReceiptPreviewOpen(false);
    router.push('/dashboard/orders');
  };

  const handlePrintBothReceipts = () => {
    window.print();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.customerId) {
      alert(t('orders.customer') + ' is required');
      return;
    }

    const hasCustomerDraft = customerForm.name.trim() || customerForm.phone.trim();
    if (hasCustomerDraft && !formData.customerId) {
      alert('Please create the customer first or select an existing one before submitting the order.');
      return;
    }

    if (orderItems.length === 0) {
      alert('At least one item is required');
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: parseInt(formData.customerId),
          deliveryMethod: formData.deliveryMethod,
          deliveryAddress: isDeliverySelected ? (formData.deliveryAddress || null) : null,
          notes: formData.notes || null,
          discount: Number(formData.discount || 0),
          deliveryFee: calculateDeliveryFee(),
          workerId: formData.workerId ? Number(formData.workerId) : null,
          predictedDeliveryDate: formData.predictedDeliveryDate || null,
          paymentMethod: formData.paymentMethod,
          paymentSubType: formData.paymentMethod === 'cash' ? formData.paymentSubType : null,
          downPaymentAmount: formData.paymentMethod === 'partial' ? Number(formData.downPaymentAmount || 0) : 0,
          items: orderItems,
        }),
      });

      if (response.ok) {
        const createdPayload = await response.json().catch(() => null);
        const createdOrderId = Number(createdPayload?.order?.id);

        if (!Number.isFinite(createdOrderId) || createdOrderId <= 0) {
          throw new Error(locale === 'ar' ? 'تم إنشاء الطلب ولكن تعذر تحميل بيانات الإيصال' : 'Order created but failed to load receipt data');
        }

        await loadReceiptPreviewData(createdOrderId, createdPayload?.invoice ?? null);
        setIsReceiptPreviewOpen(true);
      } else {
        let errorMessage = locale === 'ar' ? 'فشل إنشاء الطلب' : 'Failed to create order';
        const contentType = response.headers.get('content-type') || '';

        if (contentType.includes('application/json')) {
          const data = await response.json().catch(() => null);
          if (data?.error) {
            errorMessage = data.error;
          }
        }

        alert(errorMessage);
      }
    } catch (error) {
      console.error('Failed to create order:', error);
      alert(error instanceof Error ? error.message : (locale === 'ar' ? 'فشل إنشاء الطلب' : 'Failed to create order'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const getServiceName = (id: number) => {
    const service = services.find(s => s.id === id);
    return service ? (locale === 'en' ? service.nameEn : service.nameAr) : '';
  };

  const getItemName = (id: number) => {
    const item = items.find(i => i.id === id);
    return item ? (locale === 'en' ? item.nameEn : item.nameAr) : '';
  };

  const receiptItems = receiptPreviewData?.items || [];
  const receiptSubtotal = receiptItems.reduce((sum: number, row: any) => sum + Number(row.orderItem?.totalPrice || 0), 0);
  const receiptDiscount = Number(receiptPreviewData?.order?.discountAmount || 0);
  const receiptDeliveryFee = Number(receiptPreviewData?.order?.deliveryFee || 0);
  const receiptFinalTotal = Number(receiptPreviewData?.order?.totalAmount || receiptPreviewData?.invoice?.totalAmount || 0);
  const isDeliveryOrder = receiptPreviewData?.order?.deliveryMethod === 'delivery';

  const getReceiptServiceName = (row: any) => {
    if (locale === 'ar') {
      return row?.service?.nameAr || row?.service?.nameEn || '-';
    }
    return row?.service?.nameEn || row?.service?.nameAr || '-';
  };

  const getReceiptItemName = (row: any) => {
    if (locale === 'ar') {
      return row?.item?.nameAr || row?.item?.nameEn || '-';
    }
    return row?.item?.nameEn || row?.item?.nameAr || '-';
  };

  const formCardClass = 'rounded-2xl border border-slate-200 bg-[#F8F9FA] p-5 shadow-sm';
  const labelClass = 'mb-2 block text-sm font-medium text-slate-700';
  const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-slate-400 focus:ring-2 focus:ring-slate-200';
  const iconInputClass = `${inputClass} pr-11`;

  if (isLoading) {
    return (
      <DashboardLayout>
        <div className="text-center py-12">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
          <p className="mt-4 text-gray-600">{t('common.loading')}</p>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-6xl space-y-6" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-gray-800">{t('orders.addOrder')}</h1>
          <button
            onClick={() => router.back()}
            className="px-4 py-2 text-gray-600 hover:text-gray-800 transition-colors"
          >
            ← {t('common.back')}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Customer & Delivery Info */}
          <section className="space-y-6 text-right">
            <div>
              <h2 className="text-3xl font-bold text-slate-900">العميل وطريقة التسليم</h2>
            </div>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 xl:items-start">
              <div className={formCardClass}>
                <div className="mb-5 flex items-center justify-between gap-2 text-lg font-semibold text-slate-900">
                  <div className="flex items-center gap-2">
                    <span>🔍</span>
                    <span>البحث عن العميل</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openQuickAdd()}
                    className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 transition hover:text-blue-800 hover:underline focus:outline-none focus:ring-2 focus:ring-blue-200 rounded"
                    aria-label="إضافة عميل سريع"
                  >
                    <span>+</span>
                    <span>إضافة عميل سريع</span>
                  </button>
                </div>
                <div className="space-y-3">
                  <div className="flex flex-col gap-4 lg:flex-row">
                    <div className="lg:basis-[35%]">
                    <label className={labelClass}>ابحث برقم الموبايل</label>
                    <div className="relative">
                      <input
                        type="tel"
                        inputMode="tel"
                        value={customerSearch}
                        onChange={(e) => {
                          setCustomerSearch(e.target.value);
                          if (!e.target.value.trim()) {
                            setCustomerMessage(null);
                            setCustomerMatches([]);
                            setUnknownPhone(null);
                            clearSearchSelection();
                          }
                        }}
                        className={iconInputClass}
                        placeholder="اكتب رقم الموبايل"
                      />
                      <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-slate-400">📱</span>
                    </div>
                    </div>

                    <div className="lg:basis-[65%]">
                    <label className={labelClass}>العميل</label>
                    <div className="relative">
                      <select
                        value={formData.customerId}
                        onChange={(e) => {
                          // A pick from the list is the user's choice; the search must not undo it.
                          searchSelectedIdRef.current = null;
                          setFormData({ ...formData, customerId: e.target.value });
                        }}
                        className={`${iconInputClass} appearance-none`}
                        required
                      >
                        <option value="">اختر العميل</option>
                        {customers.map(customer => (
                          <option key={customer.id} value={customer.id}>
                            {customer.name} {customer.phone ? `(${customer.phone})` : ''}
                          </option>
                        ))}
                      </select>
                      <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-slate-400">⌄</span>
                    </div>
                    </div>
                  </div>

                  {customerMessage && <p className="text-sm text-slate-600">{customerMessage}</p>}

                  {customerMatches.length > 0 && (
                    <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
                      {customerMatches.map((match) => (
                        <li key={match.id}>
                          <button
                            type="button"
                            onClick={() => selectCustomerFromSearch(match)}
                            className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start text-sm transition hover:bg-blue-50 focus:bg-blue-50 focus:outline-none"
                          >
                            <span className="font-medium text-slate-800">{match.name}</span>
                            <span className="text-slate-500" dir="ltr">{match.phone || '—'}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  {unknownPhone && (
                    <button
                      type="button"
                      onClick={() => openQuickAdd(unknownPhone)}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-100"
                    >
                      + {locale === 'ar' ? `إضافة عميل جديد بالرقم ${unknownPhone}` : `Add a new customer with ${unknownPhone}`}
                    </button>
                  )}
                </div>
              </div>

              <div className={formCardClass}>
                <div className="mb-5 flex items-center gap-2 text-lg font-semibold text-slate-900">
                  <span>🚚</span>
                  <span>التسليم</span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className={labelClass}>التاريخ المتوقع للتسليم</label>
                    <div className="relative">
                      <input
                        type="date"
                        value={formData.predictedDeliveryDate}
                        onChange={(e) => setFormData({ ...formData, predictedDeliveryDate: e.target.value })}
                        className={iconInputClass}
                        placeholder="اختر التاريخ"
                      />
                      <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-slate-400">📅</span>
                    </div>
                  </div>

                  <div>
                    <label className={labelClass}>طريقة التسليم</label>
                    <div className="relative">
                      <select
                        value={formData.deliveryMethod}
                        onChange={(e) => setFormData({ ...formData, deliveryMethod: e.target.value as 'pickup' | 'delivery' })}
                        className={`${inputClass} appearance-none pl-10`}
                      >
                        <option value="delivery">توصيل</option>
                        <option value="pickup">استلام</option>
                      </select>
                      <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-slate-400">⌄</span>
                    </div>
                  </div>
                </div>

                {/* Delivery-only fields: kept mounted so they can animate open and closed. */}
                <div
                  className="delivery-extra"
                  data-open={isDeliverySelected}
                  aria-hidden={!isDeliverySelected}
                  inert={!isDeliverySelected}
                >
                  <div className="delivery-extra__inner">
                    <div className="grid grid-cols-1 gap-4 border-t border-dashed border-slate-200 pt-4 sm:grid-cols-2">
                      <div className="delivery-extra__field">
                        <label className={labelClass}>رسوم التوصيل</label>
                        <div className="relative">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={formData.deliveryFee}
                            onChange={(e) => setFormData({ ...formData, deliveryFee: e.target.value })}
                            className={`${inputClass} pl-16 pr-11`}
                            placeholder="0.00"
                          />
                          <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-slate-400">🚚</span>
                          <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-sm font-medium text-slate-500">ج.م</span>
                        </div>
                      </div>

                      <div className="delivery-extra__field">
                        <label className={labelClass}>📍 عنوان التوصيل</label>
                        <input
                          type="text"
                          value={formData.deliveryAddress}
                          onChange={(e) => setFormData({ ...formData, deliveryAddress: e.target.value })}
                          className={inputClass}
                          placeholder="اكتب عنوان التوصيل الكامل"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

          </section>

          {/* Add Items */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[40%_60%] xl:items-start">
            <div className="bg-white rounded-lg shadow-sm p-6 space-y-5">
              <h2 className="text-lg font-semibold text-gray-800">{t('orderItems.addItem')}</h2>

              <div className="space-y-5">
                <div>
                  <h3 className="mb-3 text-sm font-semibold text-gray-700">{locale === 'ar' ? 'الخدمات' : 'Services'}</h3>
                  <div className="flex flex-wrap gap-3">
                    {services.filter(service => service.isActive).map((service) => {
                      const isSelected = Number(currentItem.serviceId) === service.id;
                      return (
                        <button
                          key={service.id}
                          type="button"
                          onClick={() => {
                            setCurrentItem({
                              serviceId: String(service.id),
                              category: 'all',
                            });
                            setItemSearch('');
                          }}
                          className={`rounded-xl border px-4 py-3 text-sm font-medium transition ${
                            isSelected
                              ? 'border-blue-600 bg-blue-50 text-blue-700 shadow-sm'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {locale === 'en' ? service.nameEn : service.nameAr}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {currentItem.serviceId ? (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-gray-700">{locale === 'ar' ? 'فئات الأصناف' : 'Item Categories'}</h3>
                    <div className="flex flex-wrap gap-2">
                      {availableCategories.map((category) => {
                        const isSelected = currentItem.category === category.value;
                        return (
                          <button
                            key={category.value}
                            type="button"
                            onClick={() => setCurrentItem((prev) => ({ ...prev, category: category.value }))}
                            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                              isSelected
                                ? 'border-blue-600 bg-blue-600 text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {category.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-600">{locale === 'ar' ? 'اختر خدمة لعرض الأصناف' : 'Choose a service to view items'}</p>
                )}

                {currentItem.serviceId && (
                  <div>
                    <label className="mb-2 block text-sm font-medium text-gray-700">{locale === 'ar' ? 'ابحث عن صنف' : 'Search item'}</label>
                    <input
                      type="text"
                      value={itemSearch}
                      onChange={(e) => setItemSearch(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                      placeholder={locale === 'ar' ? 'ابحث عن صنف' : 'Search item'}
                    />
                  </div>
                )}

                {currentItem.serviceId ? (
                  <div>
                    <h3 className="mb-3 text-sm font-semibold text-gray-700">{locale === 'ar' ? 'الأصناف' : 'Items'}</h3>
                    {visibleItems.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                        {availableItems.length > 0 && normalizedItemSearch
                          ? (locale === 'ar' ? `لا توجد أصناف تطابق "${itemSearch.trim()}"` : `No items match "${itemSearch.trim()}"`)
                          : (locale === 'ar' ? 'لا توجد أصناف متاحة' : 'No items available')}
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                        {visibleItems
                          .map((item) => {
                            const itemPrice = getPrice(Number(currentItem.serviceId), item.id);
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => addSelectedItem(Number(currentItem.serviceId), item.id)}
                                className="rounded-xl border border-slate-200 bg-white p-3 text-start shadow-sm transition hover:border-blue-300 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-200"
                              >
                                <div className="text-sm font-semibold text-slate-800">
                                  {locale === 'en' ? item.nameEn : item.nameAr}
                                </div>
                                <div className="mt-2 text-xs font-medium text-slate-600">
                                  {formatCurrency(itemPrice, locale)}
                                </div>
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            </div>

            {orderItems.length > 0 && (
              <div className="bg-white rounded-lg shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="min-w-[760px] w-full">
                    <thead className="bg-gray-50 border-b border-gray-200">
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                          {t('orderItems.service')}
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                          {t('orderItems.item')}
                        </th>
                        <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase">
                          {t('orderItems.quantity')}
                        </th>
                        <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">
                          {t('orderItems.unitPrice')}
                        </th>
                        <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">
                          {t('orderItems.totalPrice')}
                        </th>
                        <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase">
                          {t('common.actions')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {orderItems.map((item, index) => (
                        <tr key={`${item.serviceId}-${item.itemId}-${index}`} className="hover:bg-gray-50">
                          <td className="px-6 py-4 text-sm text-gray-900">{getServiceName(item.serviceId)}</td>
                          <td className="px-6 py-4 text-sm text-gray-900">{getItemName(item.itemId)}</td>
                          <td className="px-6 py-4 text-sm text-gray-900 text-center">
                            <div className="flex items-center justify-center gap-2">
                              <button
                                type="button"
                                onClick={() => updateOrderItemQuantity(index, -1)}
                                className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-300 text-slate-600 transition hover:bg-slate-100"
                                aria-label="Decrease quantity"
                              >
                                −
                              </button>
                              <span>{item.quantity}</span>
                              <button
                                type="button"
                                onClick={() => updateOrderItemQuantity(index, 1)}
                                className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-300 text-slate-600 transition hover:bg-slate-100"
                                aria-label="Increase quantity"
                              >
                                +
                              </button>
                            </div>
                          </td>
                          <td className="px-6 py-4 text-sm text-gray-900 text-right">
                            {isAdmin ? (
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={priceDrafts[index] ?? item.unitPrice}
                                onChange={(event) => updateOrderItemUnitPrice(index, event.target.value)}
                                onBlur={() => commitOrderItemUnitPrice(index)}
                                className="w-[92px] rounded border border-slate-200 bg-white px-2 py-1 text-right text-sm text-slate-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                                aria-label={`Unit price for ${getItemName(item.itemId)}`}
                              />
                            ) : (
                              <span>{formatCurrency(item.unitPrice, locale)}</span>
                            )}
                          </td>
                          <td className="px-6 py-4 text-sm font-medium text-gray-900 text-right">
                            {formatCurrency(item.totalPrice, locale)}
                          </td>
                          <td className="px-6 py-4 text-center">
                            <div className="flex items-center justify-center">
                              <button
                                type="button"
                                onClick={() => removeItem(index)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-red-600 transition hover:bg-red-50 hover:text-red-700 focus:outline-none focus:ring-2 focus:ring-red-200"
                                aria-label="حذف الصنف"
                                title="حذف الصنف"
                              >
                                <svg
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="1.8"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  className="h-4 w-4"
                                  aria-hidden="true"
                                >
                                  <path d="M3 6h18" />
                                  <path d="M8 6V4h8v2" />
                                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                  <path d="M10 11v6" />
                                  <path d="M14 11v6" />
                                </svg>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-gray-50">
                        <td colSpan={4} className="px-6 py-4 text-right text-gray-800">الإجمالي الفرعي:</td>
                        <td className="px-6 py-4 text-right text-gray-900">{formatCurrency(calculateSubtotal(), locale)}</td>
                        <td></td>
                      </tr>
                      <tr className="bg-gray-50">
                        <td colSpan={4} className="px-6 py-4 text-right text-gray-800">الخصم:</td>
                        <td className="px-6 py-4 text-right text-gray-900">-{formatCurrency(calculateDiscount(), locale)}</td>
                        <td></td>
                      </tr>
                      <tr className="bg-gray-50">
                        <td colSpan={4} className="px-6 py-4 text-right text-gray-800">رسوم التوصيل:</td>
                        <td className="px-6 py-4 text-right text-gray-900">{formatCurrency(calculateDeliveryFee(), locale)}</td>
                        <td></td>
                      </tr>
                      <tr className="bg-gray-50 font-semibold">
                        <td colSpan={4} className="px-6 py-4 text-right text-gray-800">{t('common.total')}:</td>
                        <td className="px-6 py-4 text-right text-lg text-gray-900">{formatCurrency(calculateTotal(), locale)}</td>
                        <td></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[30%_70%]">
            <div className={formCardClass}>
              <label className={labelClass}>ملاحظات</label>
              <div className="relative">
                <textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className={`${iconInputClass} min-h-36 resize-y`}
                  rows={5}
                  placeholder="اكتب أي ملاحظات إضافية هنا..."
                />
                <span className="pointer-events-none absolute right-4 top-4 text-slate-400">📄</span>
              </div>
            </div>

            <div className={`${formCardClass} space-y-4`}>
              <h3 className="text-xl font-bold text-slate-900">الدفع</h3>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                <div>
                  <label className={labelClass}>طريقة الدفع</label>
                  <div className="relative">
                    <select
                      value={formData.paymentMethod}
                      onChange={(e) => setFormData({
                        ...formData,
                        paymentMethod: e.target.value,
                        paymentSubType: e.target.value === 'cash' ? formData.paymentSubType : 'pay_now',
                        downPaymentAmount: e.target.value === 'partial' ? formData.downPaymentAmount : '0',
                      })}
                      className={`${inputClass} appearance-none pl-10`}
                    >
                      <option value="partial">جزئي</option>
                      <option value="cash">نقدي</option>
                      <option value="visa">فيزا</option>
                    </select>
                    <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-slate-400">⌄</span>
                  </div>
                </div>

                <div>
                  <label className={labelClass}>الحساب</label>
                  <div className="relative">
                    <select
                      value={formData.paymentAccount}
                      onChange={(e) => setFormData({ ...formData, paymentAccount: e.target.value })}
                      className={`${iconInputClass} appearance-none pl-10`}
                    >
                      <option value="">اختر الحساب</option>
                      <option value="cashbox">الخزنة الرئيسية</option>
                      <option value="bank">الحساب البنكي</option>
                      <option value="wallet">المحفظة</option>
                    </select>
                    <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-slate-400">💼</span>
                    <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-slate-400">⌄</span>
                  </div>
                </div>

                {formData.paymentMethod === 'partial' && (
                  <div>
                    <label className={labelClass}>مبلغ مقدم</label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={formData.downPaymentAmount}
                        onChange={(e) => setFormData({ ...formData, downPaymentAmount: e.target.value })}
                        className={`${inputClass} pl-16 pr-11`}
                        placeholder="0.00"
                      />
                      <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-slate-400">💵</span>
                      <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-sm font-medium text-slate-500">ج.م</span>
                    </div>
                  </div>
                )}
              </div>

              {formData.paymentMethod === 'cash' && (
                <div>
                  <label className={labelClass}>خيار الدفع النقدي</label>
                  <div className="relative">
                    <select
                      value={formData.paymentSubType}
                      onChange={(e) => setFormData({ ...formData, paymentSubType: e.target.value })}
                      className={`${inputClass} appearance-none pl-10`}
                    >
                      <option value="pay_now">الدفع الآن</option>
                      <option value="pay_on_delivery">الدفع عند التسليم</option>
                    </select>
                    <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-slate-400">⌄</span>
                  </div>
                </div>
              )}

              <div>
                <label className={labelClass}>الخصم</label>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.discount}
                    onChange={(e) => setFormData({ ...formData, discount: e.target.value })}
                    className={`${inputClass} pl-16 pr-11`}
                    placeholder="0.00"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-slate-400">🏷️</span>
                  <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-sm font-medium text-slate-500">ج.م</span>
                </div>
              </div>
            </div>
          </div>

          {isDrawerOpen === false && (
            (formData.paymentMethod === 'cash' && formData.paymentSubType !== 'pay_on_delivery') ||
            (formData.paymentMethod === 'partial' && Number(formData.downPaymentAmount || 0) > 0)
          ) && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <span>
                {locale === 'ar'
                  ? 'الخزنة مقفولة، فالدفع النقدي دلوقتي مش هيتسجل والطلب هيترفض. افتح الخزنة الأول أو اختار "الدفع عند الاستلام".'
                  : 'The cash drawer is closed, so a cash payment now will be rejected. Open the drawer first or choose pay on delivery.'}
              </span>
              <a href="/dashboard/pos" target="_blank" rel="noreferrer" className="rounded-lg bg-white px-3 py-1.5 font-semibold text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100">
                {locale === 'ar' ? 'افتح الخزنة ↗' : 'Open the drawer ↗'}
              </a>
            </div>
          )}

          {/* Submit */}
          <div className="flex gap-4">
            <button
              type="submit"
              disabled={isSubmitting || orderItems.length === 0}
              className="flex-1 px-6 py-3 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white font-semibold rounded-lg transition-colors"
            >
              {isSubmitting ? t('common.loading') : t('common.submit')}
            </button>
            <button
              type="button"
              onClick={() => router.back()}
              className="px-6 py-3 bg-gray-200 hover:bg-gray-300 text-gray-800 font-semibold rounded-lg transition-colors"
            >
              {t('common.cancel')}
            </button>
          </div>
        </form>

        {isQuickAddOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
            onClick={() => setIsQuickAddOpen(false)}
            aria-modal="true"
            role="dialog"
          >
            <div
              className="w-full max-w-md rounded-2xl border border-slate-200 bg-[#F8F9FA] p-5 shadow-xl"
              dir={locale === 'ar' ? 'rtl' : 'ltr'}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="mb-5 flex items-center justify-between gap-3 text-lg font-semibold text-slate-900">
                <button
                  type="button"
                  onClick={() => setIsQuickAddOpen(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-200 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-200"
                  aria-label="إغلاق"
                >
                  ×
                </button>
                <div className="flex items-center gap-2">
                  <span>👤</span>
                  <span>إضافة عميل سريع</span>
                </div>
                <span className="w-8" />
              </div>

              <form
                className="space-y-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  handleCreateCustomer();
                }}
              >
                <div>
                  <label htmlFor="quick-add-name" className={labelClass}>اسم العميل</label>
                  <input
                    id="quick-add-name"
                    type="text"
                    value={customerForm.name}
                    maxLength={255}
                    autoFocus
                    onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                    className={inputClass}
                    placeholder="اكتب اسم العميل"
                  />
                </div>

                <div>
                  <label htmlFor="quick-add-phone" className={labelClass}>رقم الموبايل</label>
                  <div className="relative">
                    <input
                      id="quick-add-phone"
                      type="tel"
                      inputMode="tel"
                      value={customerForm.phone}
                      onChange={(e) => setCustomerForm({ ...customerForm, phone: e.target.value })}
                      className={iconInputClass}
                      placeholder="01xxxxxxxxx"
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-slate-400">📱</span>
                  </div>
                </div>

                {quickAddError && (
                  <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                    <p>{quickAddError.message}</p>
                    {quickAddError.existing && (
                      <button
                        type="button"
                        onClick={() => pickExistingCustomer(quickAddError.existing!)}
                        className="mt-2 inline-flex items-center rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-red-700 shadow-sm ring-1 ring-red-200 transition hover:bg-red-100"
                      >
                        {`اختيار ${quickAddError.existing.name} (${quickAddError.existing.phone})`}
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isCreatingCustomer}
                  className="w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-slate-800 disabled:bg-slate-400"
                >
                  {isCreatingCustomer ? t('common.loading') : 'إنشاء عميل جديد'}
                </button>
              </form>
            </div>
          </div>
        )}

        {isReceiptPreviewOpen && (
          <div
            className="receipt-preview-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
            aria-modal="true"
            role="dialog"
          >
            <div
              className="receipt-preview-container w-full max-w-6xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
              dir={locale === 'ar' ? 'rtl' : 'ltr'}
            >
              <div className="receipt-preview-actions flex items-center justify-between border-b border-slate-200 px-6 py-4">
                <h3 className="text-xl font-bold text-slate-900">معاينة الإيصالات</h3>
                <button
                  type="button"
                  onClick={handleCloseReceiptPreview}
                  className="receipt-preview-close inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
                  aria-label="إغلاق"
                >
                  ×
                </button>
              </div>

              <div className="max-h-[75vh] overflow-y-auto p-6">
                {isReceiptPreviewLoading ? (
                  <div className="py-10 text-center text-slate-500">{t('common.loading')}</div>
                ) : !receiptPreviewData ? (
                  <div className="py-10 text-center text-slate-500">{locale === 'ar' ? 'لا توجد بيانات للإيصال' : 'No receipt data available'}</div>
                ) : (
                  <div id="dual-receipt-print-root" className="space-y-6">
                    <div className="receipt-grid grid grid-cols-1 gap-6 xl:grid-cols-2">
                      <section className="receipt-panel rounded-xl border border-slate-200 p-5">
                        <h4 className="mb-4 text-lg font-bold text-slate-900">إيصال العميل</h4>

                        <div className="mb-4 grid grid-cols-1 gap-2 text-sm text-slate-700">
                          <p><span className="font-semibold">رقم الطلب:</span> {receiptPreviewData.order?.orderNumber || '-'}</p>
                          <p><span className="font-semibold">اسم العميل:</span> {receiptPreviewData.customer?.name || '-'}</p>
                          <p><span className="font-semibold">رقم الهاتف:</span> {receiptPreviewData.customer?.phone || '-'}</p>
                          <p><span className="font-semibold">تاريخ الطلب:</span> {receiptPreviewData.order?.createdAt ? formatDate(receiptPreviewData.order.createdAt, locale) : '-'}</p>
                        </div>

                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="min-w-full text-sm">
                            <thead className="bg-slate-50">
                              <tr>
                                <th className="px-3 py-2 text-right font-semibold text-slate-700">الصنف</th>
                                <th className="px-3 py-2 text-right font-semibold text-slate-700">الخدمة</th>
                                <th className="px-3 py-2 text-center font-semibold text-slate-700">الكمية</th>
                                <th className="px-3 py-2 text-right font-semibold text-slate-700">سعر الوحدة</th>
                                <th className="px-3 py-2 text-right font-semibold text-slate-700">الإجمالي</th>
                              </tr>
                            </thead>
                            <tbody>
                              {receiptItems.map((row: any) => (
                                <tr key={row.orderItem?.id} className="border-t border-slate-200">
                                  <td className="px-3 py-2 text-slate-800">{getReceiptItemName(row)}</td>
                                  <td className="px-3 py-2 text-slate-800">{getReceiptServiceName(row)}</td>
                                  <td className="px-3 py-2 text-center text-slate-800">{row.orderItem?.quantity ?? '-'}</td>
                                  <td className="px-3 py-2 text-slate-800">{formatCurrency(row.orderItem?.unitPrice || 0, locale)}</td>
                                  <td className="px-3 py-2 font-medium text-slate-900">{formatCurrency(row.orderItem?.totalPrice || 0, locale)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        <div className="mt-4 space-y-2 text-sm text-slate-800">
                          <p className="flex items-center justify-between"><span>الإجمالي الفرعي</span><span>{formatCurrency(receiptSubtotal, locale)}</span></p>
                          {receiptDiscount > 0 && (
                            <p className="flex items-center justify-between"><span>الخصم</span><span>-{formatCurrency(receiptDiscount, locale)}</span></p>
                          )}
                          {isDeliveryOrder && (
                            <p className="flex items-center justify-between"><span>رسوم التوصيل</span><span>{formatCurrency(receiptDeliveryFee, locale)}</span></p>
                          )}
                          <p className="flex items-center justify-between border-t border-slate-200 pt-2 text-base font-bold"><span>الإجمالي النهائي</span><span>{formatCurrency(receiptFinalTotal, locale)}</span></p>
                        </div>

                        {isDeliveryOrder && receiptPreviewData.order?.deliveryAddress && (
                          <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                            <p className="font-semibold">عنوان التوصيل</p>
                            <p className="mt-1">{receiptPreviewData.order.deliveryAddress}</p>
                          </div>
                        )}

                        <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900">
                          المغسلة غير مسؤولة عن الملابس بعد مرور يومين من تاريخ استلام الطلب
                        </div>
                      </section>

                      <section className="receipt-panel receipt-worker rounded-xl border border-slate-200 p-5">
                        <h4 className="mb-4 text-lg font-bold text-slate-900">إيصال العامل</h4>

                        <div className="mb-4 grid grid-cols-1 gap-2 text-sm text-slate-700">
                          <p><span className="font-semibold">رقم الطلب:</span> {receiptPreviewData.order?.orderNumber || '-'}</p>
                        </div>

                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="min-w-full text-sm">
                            <thead className="bg-slate-50">
                              <tr>
                                <th className="px-3 py-2 text-right font-semibold text-slate-700">الصنف</th>
                                <th className="px-3 py-2 text-right font-semibold text-slate-700">الخدمة</th>
                                <th className="px-3 py-2 text-center font-semibold text-slate-700">الكمية</th>
                              </tr>
                            </thead>
                            <tbody>
                              {receiptItems.map((row: any) => (
                                <tr key={`worker-${row.orderItem?.id}`} className="border-t border-slate-200">
                                  <td className="px-3 py-2 text-slate-800">{getReceiptItemName(row)}</td>
                                  <td className="px-3 py-2 text-slate-800">{getReceiptServiceName(row)}</td>
                                  <td className="px-3 py-2 text-center text-slate-800">{row.orderItem?.quantity ?? '-'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    </div>
                  </div>
                )}
              </div>

              <div className="receipt-preview-actions flex items-center justify-between gap-3 border-t border-slate-200 px-6 py-4">
                <button
                  type="button"
                  onClick={handleCloseReceiptPreview}
                  className="rounded-lg bg-slate-200 px-4 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-300"
                >
                  {locale === 'ar' ? 'إغلاق' : 'Close'}
                </button>
                <button
                  type="button"
                  onClick={handlePrintBothReceipts}
                  className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
                >
                  طباعة الإيصالين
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

            #dual-receipt-print-root,
            #dual-receipt-print-root * {
              visibility: visible;
            }

            .receipt-preview-overlay {
              position: static !important;
              background: transparent !important;
              padding: 0 !important;
            }

            .receipt-preview-container {
              width: 100% !important;
              max-width: none !important;
              border: none !important;
              border-radius: 0 !important;
              box-shadow: none !important;
            }

            #dual-receipt-print-root {
              position: absolute;
              inset: 0;
              width: 100%;
              padding: 16px;
              background: #fff;
            }

            .receipt-grid {
              display: block !important;
            }

            .receipt-panel {
              break-inside: avoid;
              page-break-inside: avoid;
              margin-bottom: 16px;
            }

            .receipt-worker {
              break-before: page;
              page-break-before: always;
            }

            .receipt-preview-actions,
            .receipt-preview-close {
              display: none !important;
            }
          }
        `}</style>
      </div>
    </DashboardLayout>
  );
}
