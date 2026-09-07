'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { formatCurrency, formatDate } from '@/lib/utils';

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
  const [editingItemIndex, setEditingItemIndex] = useState<number | null>(null);
  const [customerForm, setCustomerForm] = useState({ name: '', phone: '' });
  const [isCreatingCustomer, setIsCreatingCustomer] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [customerMessage, setCustomerMessage] = useState<string | null>(null);
  const quantityInputRef = useRef<HTMLInputElement | null>(null);
  const [currentItem, setCurrentItem] = useState({
    serviceId: '',
    category: 'all',
    itemId: '',
    quantity: 1,
    unitPrice: '',
    notes: '',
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

  const filteredItems = (() => {
    if (!currentItem.serviceId) return [] as Item[];
    return availableItems;
  })();

  useEffect(() => {
    if (!currentItem.serviceId) {
      if (currentItem.itemId) {
        setCurrentItem((prev) => ({ ...prev, itemId: '', unitPrice: '' }));
      }
      return;
    }

    if (currentItem.itemId && !availableItems.some((item) => item.id === Number(currentItem.itemId))) {
      setCurrentItem((prev) => ({ ...prev, itemId: '', unitPrice: '' }));
    }
  }, [currentItem.serviceId, currentItem.category, currentItem.itemId, availableItems]);

  useEffect(() => {
    if (currentItem.itemId) {
      quantityInputRef.current?.focus();
      quantityInputRef.current?.select();
    }
  }, [currentItem.itemId]);

  useEffect(() => {
    if (!currentItem.serviceId || !currentItem.itemId) {
      return;
    }

    setCurrentItem((prev) => {
      if (prev.unitPrice !== '') {
        return prev;
      }

      const defaultPrice = getPrice(parseInt(prev.serviceId), parseInt(prev.itemId));

      if (!isAdmin) {
        return {
          ...prev,
          unitPrice: String(defaultPrice),
        };
      }

      return {
        ...prev,
        unitPrice: String(defaultPrice),
      };
    });
  }, [currentItem.serviceId, currentItem.itemId, isAdmin]);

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

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!customerSearch.trim()) {
        setCustomerMessage(null);
        return;
      }

      fetch(`/api/customers?search=${encodeURIComponent(customerSearch)}`)
        .then(r => r.json())
        .then((data) => {
          if (Array.isArray(data) && data.length > 0) {
            const matchedCustomer = data[0];
            setFormData((prev) => ({ ...prev, customerId: String(matchedCustomer.id) }));
            setCustomerMessage(locale === 'ar' ? `تم العثور على العميل: ${matchedCustomer.name}` : `Matched ${matchedCustomer.name}`);
          } else {
            setCustomerMessage(locale === 'ar' ? 'لم يتم العثور على عميل حالي. يمكنك إنشاء عميل جديد بالأسفل.' : 'No existing customer found. You can create a new customer below.');
          }
        })
        .catch(() => setCustomerMessage(locale === 'ar' ? 'تعذر البحث عن العملاء الآن.' : 'Unable to search customers right now.'));
    }, 400);

    return () => clearTimeout(timer);
  }, [customerSearch, locale]);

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
    if (!customerForm.name.trim() || !customerForm.phone.trim()) {
      setCustomerMessage(locale === 'ar' ? 'اسم العميل ورقم الموبايل مطلوبان.' : 'Customer name and mobile number are required.');
      return;
    }

    setIsCreatingCustomer(true);
    try {
      const response = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: customerForm.name.trim(), phone: customerForm.phone.trim() }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to create customer');
      }

      const newCustomer = await response.json();
      setCustomers((prev) => [newCustomer, ...prev]);
      setFormData((prev) => ({ ...prev, customerId: String(newCustomer.id) }));
      setCustomerSearch(newCustomer.phone || '');
      setCustomerForm({ name: '', phone: '' });
      setCustomerMessage(locale === 'ar' ? `تم إنشاء العميل ${newCustomer.name}.` : `Customer ${newCustomer.name} created.`);
      setIsQuickAddOpen(false);
    } catch (error) {
      console.error('Failed to create customer:', error);
      setCustomerMessage(error instanceof Error ? error.message : (locale === 'ar' ? 'فشل إنشاء العميل.' : 'Failed to create customer.'));
    } finally {
      setIsCreatingCustomer(false);
    }
  };

  const getPrice = (serviceId: number, itemId: number): number => {
    const priceEntry = pricing.find(p => p.serviceId === serviceId && p.itemId === itemId);
    return priceEntry ? parseFloat(priceEntry.price) : 0;
  };

  const addItem = () => {
    if (!currentItem.serviceId || !currentItem.itemId) {
      alert(t('orderItems.service') + ' and ' + t('orderItems.item') + ' are required');
      return;
    }

    const defaultUnitPrice = getPrice(parseInt(currentItem.serviceId), parseInt(currentItem.itemId));
    const unitPrice = isAdmin
      ? (currentItem.unitPrice === '' ? defaultUnitPrice : Number(currentItem.unitPrice))
      : defaultUnitPrice;

    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      alert('Unit price must be a valid non-negative number');
      return;
    }

    const totalPrice = unitPrice * currentItem.quantity;

    const newItem: OrderItem = {
      serviceId: parseInt(currentItem.serviceId),
      itemId: parseInt(currentItem.itemId),
      quantity: currentItem.quantity,
      unitPrice,
      totalPrice,
      notes: currentItem.notes,
    };

    if (editingItemIndex !== null) {
      setOrderItems((prev) => prev.map((item, index) => (index === editingItemIndex ? newItem : item)));
      setEditingItemIndex(null);
    } else {
      setOrderItems([...orderItems, newItem]);
    }

    setCurrentItem({ serviceId: '', category: 'all', itemId: '', quantity: 1, unitPrice: '', notes: '' });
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

    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return;
    }

    updateOrderItem(index, { unitPrice: parsed });
  };

  const handleEditItem = (index: number) => {
    const item = orderItems[index];

    setCurrentItem({
      serviceId: String(item.serviceId),
      category: 'all',
      itemId: String(item.itemId),
      quantity: item.quantity,
      unitPrice: String(item.unitPrice),
      notes: item.notes,
    });
    setEditingItemIndex(index);
  };

  const cancelEditItem = () => {
    setEditingItemIndex(null);
    setCurrentItem({ serviceId: '', category: 'all', itemId: '', quantity: 1, unitPrice: '', notes: '' });
  };

  const removeItem = (index: number) => {
    setOrderItems(orderItems.filter((_, i) => i !== index));
  };

  const calculateSubtotal = () => {
    return orderItems.reduce((sum, item) => sum + item.totalPrice, 0);
  };

  const calculateDiscount = () => {
    const subtotal = calculateSubtotal();
    const discount = Number(formData.discount || 0);
    return Math.max(0, Math.min(discount, subtotal));
  };

  const calculateDeliveryFee = () => {
    return Number(formData.deliveryFee || 0);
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
          deliveryAddress: formData.deliveryAddress || null,
          notes: formData.notes || null,
          discount: Number(formData.discount || 0),
          deliveryFee: Number(formData.deliveryFee || 0),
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

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
              <div className={`${formCardClass} xl:col-span-6`}> 
                <div className="mb-5 flex items-center justify-between gap-2 text-lg font-semibold text-slate-900">
                  <div className="flex items-center gap-2">
                    <span>🔍</span>
                    <span>البحث عن العميل</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsQuickAddOpen(true)}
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
                        type="text"
                        value={customerSearch}
                        onChange={(e) => {
                          setCustomerSearch(e.target.value);
                          if (!e.target.value.trim()) {
                            setCustomerMessage(null);
                            setFormData((prev) => ({ ...prev, customerId: '' }));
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
                        onChange={(e) => setFormData({ ...formData, customerId: e.target.value })}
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
                </div>
              </div>

              <div className={`${formCardClass} xl:col-span-3`}>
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

              <div className={`${formCardClass} xl:col-span-3`}>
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
            </div>

            {formData.deliveryMethod === 'delivery' && (
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <div className={formCardClass}>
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

                <div className={formCardClass}>
                  <div className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700">
                    <span>📍</span>
                    <label>عنوان التوصيل</label>
                  </div>
                  <input
                    type="text"
                    value={formData.deliveryAddress}
                    onChange={(e) => setFormData({ ...formData, deliveryAddress: e.target.value })}
                    className={inputClass}
                    placeholder="اكتب عنوان التوصيل الكامل"
                  />
                </div>
              </div>
            )}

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
                            setCurrentItem((prev) => ({
                              ...prev,
                              serviceId: String(service.id),
                              category: 'all',
                              itemId: '',
                              quantity: 1,
                              unitPrice: '',
                              notes: '',
                            }));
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
                            onClick={() => setCurrentItem((prev) => ({ ...prev, category: category.value, itemId: '', unitPrice: '' }))}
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
                    {filteredItems.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                        {locale === 'ar' ? 'لا توجد أصناف متاحة' : 'No items available'}
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                        {filteredItems
                          .filter((item) => {
                            const name = locale === 'en' ? item.nameEn : item.nameAr;
                            return name.toLowerCase().includes(itemSearch.trim().toLowerCase());
                          })
                          .map((item) => {
                            const itemPrice = getPrice(Number(currentItem.serviceId), item.id);
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => addSelectedItem(Number(currentItem.serviceId), item.id)}
                                className="rounded-xl border border-slate-200 bg-white p-3 text-right shadow-sm transition hover:border-blue-300 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-200"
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
                                value={item.unitPrice}
                                onChange={(event) => updateOrderItemUnitPrice(index, event.target.value)}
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

              <div className="space-y-4">
                <div>
                  <label className={labelClass}>اسم العميل</label>
                  <input
                    type="text"
                    value={customerForm.name}
                    onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                    className={inputClass}
                    placeholder="اكتب اسم العميل"
                  />
                </div>

                <div>
                  <label className={labelClass}>رقم الموبايل</label>
                  <div className="relative">
                    <input
                      type="text"
                      value={customerForm.phone}
                      onChange={(e) => setCustomerForm({ ...customerForm, phone: e.target.value })}
                      className={iconInputClass}
                      placeholder="اكتب رقم الموبايل"
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-slate-400">📱</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCreateCustomer}
                  disabled={isCreatingCustomer}
                  className="w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-slate-800 disabled:bg-slate-400"
                >
                  {isCreatingCustomer ? t('common.loading') : 'إنشاء عميل جديد'}
                </button>
              </div>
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
