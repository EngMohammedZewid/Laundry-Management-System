'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useLocale } from '@/contexts/LocaleContext';
import { useAuth } from '@/contexts/AuthContext';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function AdminPage() {
  const { t, locale } = useLocale();
  const { user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (user && user.role !== 'admin') {
      router.push('/dashboard');
    }
  }, [user, router]);

  if (user?.role !== 'admin') {
    return null;
  }

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-gray-800">{t('admin.title')}</h1>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Users Management */}
          <div className="bg-white rounded-lg shadow-sm p-6">
            <h2 className="text-lg font-semibold text-gray-800 mb-4">
              {t('admin.users')}
            </h2>
            <p className="text-sm text-gray-600 mb-4">
              {locale === 'en' 
                ? 'Manage system users, roles, and permissions.'
                : 'إدارة مستخدمي النظام والأدوار والصلاحيات.'}
            </p>
            <button className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors">
              + {t('admin.addUser')}
            </button>
          </div>

          {/* Activity Logs */}
          <div className="bg-white rounded-lg shadow-sm p-6">
            <h2 className="text-lg font-semibold text-gray-800 mb-4">
              {t('admin.activityLogs')}
            </h2>
            <p className="text-sm text-gray-600 mb-4">
              {locale === 'en' 
                ? 'View system activity and audit logs.'
                : 'عرض نشاط النظام وسجلات المراجعة.'}
            </p>
            <button className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors">
              {locale === 'en' ? 'View Logs' : 'عرض السجلات'}
            </button>
          </div>
        </div>

        {/* System Information */}
        <div className="bg-white rounded-lg shadow-sm p-6">
          <h2 className="text-lg font-semibold text-gray-800 mb-4">
            {locale === 'en' ? 'System Information' : 'معلومات النظام'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div>
              <p className="text-gray-600">{locale === 'en' ? 'Version' : 'الإصدار'}</p>
              <p className="font-semibold text-gray-800">1.0.0</p>
            </div>
            <div>
              <p className="text-gray-600">{locale === 'en' ? 'Database' : 'قاعدة البيانات'}</p>
              <p className="font-semibold text-gray-800">PostgreSQL</p>
            </div>
            <div>
              <p className="text-gray-600">{locale === 'en' ? 'Environment' : 'البيئة'}</p>
              <p className="font-semibold text-gray-800">Production</p>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
