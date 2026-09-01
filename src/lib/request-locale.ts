import { NextRequest } from 'next/server';

export type UiLocale = 'en' | 'ar';

export function detectRequestLocale(request: NextRequest): UiLocale {
  const header = request.headers.get('accept-language')?.toLowerCase() || '';
  if (header.includes('ar')) return 'ar';
  return 'en';
}

export function localizedActiveSessionRequiredError(locale: UiLocale): string {
  return locale === 'ar'
    ? 'يجب فتح جلسة نقاط بيع قبل تسجيل دفعة نقدية.'
    : 'An active POS session is required for cash payments.';
}
