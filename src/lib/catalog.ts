/**
 * Rules for services, item categories, items and prices, shared by the catalog API and
 * the catalog pages. Pure functions only (no database), so they run in both places.
 */

import { toAsciiDigits } from '@/lib/customer-validation';

export const SERVICE_NAME_MAX = 255;
export const ITEM_NAME_MAX = 255;
export const CATEGORY_NAME_MAX = 100;
export const DESCRIPTION_MAX = 1000;
/** Highest price a single service/item pair may have, to catch typing mistakes. */
export const PRICE_MAX = 100000;

export type CatalogErrorCode =
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'NAME_AR_REQUIRED'
  | 'NAME_EN_REQUIRED'
  | 'NAME_TOO_LONG'
  | 'DESCRIPTION_TOO_LONG'
  | 'DUPLICATE_NAME'
  | 'CATEGORY_REQUIRED'
  | 'CATEGORY_NOT_FOUND'
  | 'PRICE_INVALID'
  | 'PRICE_NOT_POSITIVE'
  | 'PRICE_TOO_HIGH'
  | 'SERVICE_NOT_FOUND'
  | 'ITEM_NOT_FOUND';

export const CATALOG_ERROR_MESSAGES: Record<CatalogErrorCode, { ar: string; en: string }> = {
  FORBIDDEN: { ar: 'ليس لديك صلاحية لهذا الإجراء.', en: 'You are not allowed to do this.' },
  NOT_FOUND: { ar: 'العنصر غير موجود.', en: 'Not found.' },
  NAME_AR_REQUIRED: { ar: 'الاسم بالعربي مطلوب.', en: 'The Arabic name is required.' },
  NAME_EN_REQUIRED: { ar: 'الاسم بالإنجليزي مطلوب.', en: 'The English name is required.' },
  NAME_TOO_LONG: { ar: 'الاسم طويل جداً.', en: 'The name is too long.' },
  DESCRIPTION_TOO_LONG: { ar: 'الوصف طويل جداً.', en: 'The description is too long.' },
  DUPLICATE_NAME: { ar: 'الاسم ده موجود قبل كده.', en: 'This name already exists.' },
  CATEGORY_REQUIRED: { ar: 'اختار فئة للصنف.', en: 'Choose a category for the item.' },
  CATEGORY_NOT_FOUND: { ar: 'الفئة غير موجودة.', en: 'Category not found.' },
  PRICE_INVALID: { ar: 'السعر لازم يكون رقم، بحد أقصى رقمين بعد العلامة.', en: 'The price must be a number with at most two decimals.' },
  PRICE_NOT_POSITIVE: { ar: 'السعر لازم يكون أكبر من صفر. لو الخدمة مش متقدمة للصنف ده، شيل السعر.', en: 'The price must be more than zero. If the service isn’t offered for this item, remove the price.' },
  PRICE_TOO_HIGH: { ar: `السعر أكبر من الحد المسموح (${PRICE_MAX.toLocaleString('en-US')}).`, en: `The price is above the limit (${PRICE_MAX.toLocaleString('en-US')}).` },
  SERVICE_NOT_FOUND: { ar: 'الخدمة غير موجودة.', en: 'Service not found.' },
  ITEM_NOT_FOUND: { ar: 'الصنف غير موجود.', en: 'Item not found.' },
};

export class CatalogError extends Error {
  readonly code: CatalogErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: CatalogErrorCode, status: number, details?: Record<string, unknown>) {
    super(code);
    this.code = code;
    this.status = status;
    this.details = details;
  }

  messageFor(locale: 'ar' | 'en'): string {
    return CATALOG_ERROR_MESSAGES[this.code][locale];
  }
}

/** Trims and collapses inner whitespace. Non-strings become ''. */
export function cleanName(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

/** Comparison key for duplicate names: case and spacing don't count. */
export function nameKey(value: string): string {
  return cleanName(value).toLowerCase();
}

export function validateBilingualNames(
  body: unknown,
  maxLength: number
): { ok: true; nameAr: string; nameEn: string } | { ok: false; error: CatalogErrorCode } {
  const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const nameAr = cleanName(raw.nameAr);
  const nameEn = cleanName(raw.nameEn);
  if (!nameAr) return { ok: false, error: 'NAME_AR_REQUIRED' };
  if (!nameEn) return { ok: false, error: 'NAME_EN_REQUIRED' };
  if (nameAr.length > maxLength || nameEn.length > maxLength) return { ok: false, error: 'NAME_TOO_LONG' };
  return { ok: true, nameAr, nameEn };
}

/**
 * A price for one service/item pair: more than zero, at most two decimals, at most
 * PRICE_MAX. Accepts numbers and strings, including Arabic-Indic digits and ٫ / ,.
 * Returns the amount as a fixed two-decimal string.
 */
export function validatePrice(raw: unknown): { ok: true; price: string } | { ok: false; error: CatalogErrorCode } {
  if (raw === null || raw === undefined) return { ok: false, error: 'PRICE_INVALID' };
  const text = toAsciiDigits(String(raw)).trim().replace(/[٫,]/g, '.');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { ok: false, error: 'PRICE_INVALID' };

  const cents = Math.round(Number(text) * 100);
  if (!Number.isSafeInteger(cents)) return { ok: false, error: 'PRICE_INVALID' };
  if (cents <= 0) return { ok: false, error: 'PRICE_NOT_POSITIVE' };
  if (cents > PRICE_MAX * 100) return { ok: false, error: 'PRICE_TOO_HIGH' };

  return { ok: true, price: (cents / 100).toFixed(2) };
}

export interface PricingCellInput {
  serviceId: number;
  itemId: number;
  isOffered: boolean;
}

/**
 * Pairs of an active service and an active item that have no price row at all: priced
 * neither as offered nor as "not offered". These are what the pricing page flags as missing.
 */
export function findMissingPrices(
  services: Array<{ id: number; isActive: boolean }>,
  items: Array<{ id: number; isActive: boolean }>,
  pricing: PricingCellInput[]
): Array<{ serviceId: number; itemId: number }> {
  const known = new Set(pricing.map((row) => `${row.serviceId}:${row.itemId}`));
  const missing: Array<{ serviceId: number; itemId: number }> = [];
  for (const service of services) {
    if (!service.isActive) continue;
    for (const item of items) {
      if (!item.isActive) continue;
      if (!known.has(`${service.id}:${item.id}`)) missing.push({ serviceId: service.id, itemId: item.id });
    }
  }
  return missing;
}
