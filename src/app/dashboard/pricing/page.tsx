'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useLocale } from '@/contexts/LocaleContext';
import { useEffect, useState } from 'react';
import { formatCurrency } from '@/lib/utils';

interface Service {
  id: number;
  nameEn: string;
  nameAr: string;
}

interface Item {
  id: number;
  nameEn: string;
  nameAr: string;
}

interface PricingEntry {
  id: number;
  serviceId: number;
  itemId: number;
  price: string;
  service: Service | null;
  item: Item | null;
}

export default function PricingPage() {
  const { t, locale } = useLocale();
  const [pricing, setPricing] = useState<PricingEntry[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editPrice, setEditPrice] = useState('');

  useEffect(() => {
    Promise.all([
      fetch('/api/services').then(r => r.json()),
      fetch('/api/items').then(r => r.json()),
      fetch('/api/pricing').then(r => r.json()),
    ]).then(([servicesData, itemsData, pricingData]) => {
      setServices(servicesData);
      setItems(itemsData);
      setPricing(pricingData);
      setIsLoading(false);
    }).catch(err => {
      console.error('Failed to load data:', err);
      setIsLoading(false);
    });
  }, []);

  const handleUpdatePrice = async (id: number, serviceId: number, itemId: number, newPrice: string) => {
    try {
      const response = await fetch('/api/pricing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceId, itemId, price: parseFloat(newPrice) }),
      });
      if (response.ok) {
        const updated = await fetch('/api/pricing').then(r => r.json());
        setPricing(updated);
        setEditingId(null);
      }
    } catch (error) {
      console.error('Failed to update price:', error);
    }
  };

  const groupedPricing = services.reduce((acc, service) => {
    acc[service.id] = items.map(item => {
      const price = pricing.find(p => p.serviceId === service.id && p.itemId === item.id);
      return {
        serviceId: service.id,
        itemId: item.id,
        price: price?.price || '0.00',
        id: price?.id || 0,
      };
    });
    return acc;
  }, {} as Record<number, any[]>);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <h1 className="text-2xl font-bold text-gray-800">{t('pricing.title')}</h1>
        </div>

        <div className="bg-white rounded-lg shadow-sm overflow-x-auto">
          {isLoading ? (
            <div className="text-center py-12">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
              <p className="mt-2 text-gray-600">{t('common.loading')}</p>
            </div>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase sticky left-0 bg-gray-50">
                    {t('pricing.service')} / {t('pricing.item')}
                  </th>
                  {items.map(item => (
                    <th key={item.id} className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase min-w-[100px]">
                      {locale === 'en' ? item.nameEn : item.nameAr}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {services.map(service => (
                  <tr key={service.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium text-gray-800 sticky left-0 bg-white">
                      {locale === 'en' ? service.nameEn : service.nameAr}
                    </td>
                    {groupedPricing[service.id]?.map((priceEntry: any) => (
                      <td key={`${service.id}-${priceEntry.itemId}`} className="px-4 py-3 text-center">
                        {editingId === priceEntry.id ? (
                          <input
                            type="number"
                            step="0.01"
                            value={editPrice}
                            onChange={(e) => setEditPrice(e.target.value)}
                            onBlur={() => handleUpdatePrice(priceEntry.id, service.id, priceEntry.itemId, editPrice)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                handleUpdatePrice(priceEntry.id, service.id, priceEntry.itemId, editPrice);
                              }
                            }}
                            className="w-20 px-2 py-1 border border-blue-500 rounded text-center"
                            autoFocus
                          />
                        ) : (
                          <button
                            onClick={() => {
                              setEditingId(priceEntry.id);
                              setEditPrice(priceEntry.price);
                            }}
                            className="text-gray-700 hover:text-blue-600 hover:bg-blue-50 px-2 py-1 rounded"
                          >
                            {formatCurrency(priceEntry.price, locale)}
                          </button>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 text-sm text-blue-800">
          <p className="font-medium mb-1">
            {locale === 'en' ? '💡 Tip:' : '💡 نصيحة:'}
          </p>
          <p>
            {locale === 'en' 
              ? 'Click on any price to edit it. Press Enter or click outside to save.'
              : 'انقر على أي سعر لتعديله. اضغط Enter أو انقر خارج الحقل للحفظ.'}
          </p>
        </div>
      </div>
    </DashboardLayout>
  );
}
