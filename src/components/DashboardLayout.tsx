'use client';

import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useState } from 'react';

interface NavItem {
  label: string;
  href: string;
  icon: string;
  roles?: string[];
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, logout, isLoading } = useAuth();
  const { locale, setLocale, t, dir } = useLocale();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(true);

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/login');
    }
  }, [user, isLoading, router]);

  if (isLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
          <p className="mt-4 text-gray-600">{t('common.loading')}</p>
        </div>
      </div>
    );
  }

  const navItems: NavItem[] = [
    { label: t('nav.dashboard'), href: '/dashboard', icon: '📊' },
    { label: t('nav.customers'), href: '/dashboard/customers', icon: '👥' },
    { label: t('nav.orders'), href: '/dashboard/orders', icon: '📦' },
    { label: t('nav.deliveries'), href: '/dashboard/deliveries', icon: '🤝', roles: ['admin', 'manager', 'cashier'] },
    { label: t('nav.services'), href: '/dashboard/services', icon: '🧺', roles: ['admin', 'manager'] },
    { label: t('nav.items'), href: '/dashboard/items', icon: '👔', roles: ['admin', 'manager'] },
    { label: t('nav.pricing'), href: '/dashboard/pricing', icon: '💰', roles: ['admin', 'manager'] },
    { label: t('nav.pos'), href: '/dashboard/pos', icon: '💵', roles: ['admin', 'manager', 'cashier'] },
    { label: t('nav.financial'), href: '/dashboard/financial', icon: '📈', roles: ['admin', 'manager', 'cashier'] },
    { label: t('nav.workers'), href: '/dashboard/workers', icon: '👷', roles: ['admin', 'manager'] },
    { label: t('nav.invoices'), href: '/dashboard/invoices', icon: '📄' },
    { label: t('nav.admin'), href: '/dashboard/admin', icon: '⚙️', roles: ['admin'] },
  ];

  const filteredNavItems = navItems.filter(
    item => !item.roles || item.roles.includes(user.role)
  );

  const toggleLocale = () => {
    setLocale(locale === 'en' ? 'ar' : 'en');
  };

  return (
    <div className={`min-h-screen bg-gray-50 ${dir === 'rtl' ? 'rtl' : 'ltr'}`} dir={dir}>
      {/* Top Navigation */}
      <nav className="bg-white border-b border-gray-200 fixed top-0 left-0 right-0 z-10">
        <div className="px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center">
              <button
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="p-2 rounded-md text-gray-600 hover:text-gray-900 hover:bg-gray-100 focus:outline-none"
              >
                <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </button>
              <h1 className={`${dir === 'rtl' ? 'mr-4' : 'ml-4'} text-xl font-bold text-gray-800`}>
                {locale === 'en' ? 'Laundry Management' : 'إدارة المغسلة'}
              </h1>
            </div>

            <div className="flex items-center space-x-4 rtl:space-x-reverse">
              <button
                onClick={toggleLocale}
                className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 rounded-md transition-colors"
              >
                {locale === 'en' ? 'عربي' : 'English'}
              </button>
              
              <div className="text-sm text-gray-700">
                <span className="font-medium">{user.fullName}</span>
                <span className={`${dir === 'rtl' ? 'mr-2' : 'ml-2'} px-2 py-1 bg-blue-100 text-blue-800 rounded text-xs`}>
                  {t(`admin.roles.${user.role}`)}
                </span>
              </div>

              <button
                onClick={logout}
                className="px-4 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-md transition-colors"
              >
                {t('auth.logout')}
              </button>
            </div>
          </div>
        </div>
      </nav>

      <div className="flex pt-16">
        {/* Sidebar */}
        <aside
          className={`${
            sidebarOpen ? 'w-64' : 'w-0'
          } bg-white border-${dir === 'rtl' ? 'l' : 'r'} border-gray-200 fixed top-16 bottom-0 ${
            dir === 'rtl' ? 'right-0' : 'left-0'
          } overflow-y-auto transition-all duration-300`}
        >
          {sidebarOpen && (
            <nav className="p-4 space-y-1">
              {filteredNavItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex items-center px-4 py-3 text-gray-700 hover:bg-blue-50 hover:text-blue-600 rounded-lg transition-colors"
                >
                  <span className={`text-xl ${dir === 'rtl' ? 'ml-3' : 'mr-3'}`}>{item.icon}</span>
                  <span>{item.label}</span>
                </Link>
              ))}
            </nav>
          )}
        </aside>

        {/* Main Content */}
        <main
          className={`flex-1 p-6 ${
            sidebarOpen ? (dir === 'rtl' ? 'mr-64' : 'ml-64') : ''
          } transition-all duration-300`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
