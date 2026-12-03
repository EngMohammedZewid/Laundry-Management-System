/**
 * Customer input rules shared by the customers API and the pages that add customers.
 * Pure functions only, so they can run in the browser and on the server.
 */

export const CUSTOMER_NAME_MAX = 255;
export const CUSTOMER_TEXT_MAX = 1000;

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const EASTERN_ARABIC_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Egyptian mobile numbers: 010, 011, 012 or 015 followed by 8 digits. */
const EGYPT_MOBILE = /^01[0125]\d{8}$/;

/** Turns Arabic-Indic digits (٠١٢ / ۰۱۲) into ASCII digits. */
export function toAsciiDigits(value: string): string {
  return value.replace(/[٠-٩۰-۹]/g, (char) => {
    const arabic = ARABIC_INDIC_DIGITS.indexOf(char);
    return String(arabic >= 0 ? arabic : EASTERN_ARABIC_DIGITS.indexOf(char));
  });
}

/** Digits only, with the country code (+20 / 0020) replaced by the local leading 0. */
export function phoneDigits(raw: string): string {
  let digits = toAsciiDigits(raw).replace(/\D/g, '');
  if (digits.startsWith('0020')) digits = digits.slice(4);
  else if (digits.startsWith('20') && digits.length === 12) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith('1')) digits = `0${digits}`;
  return digits;
}

/**
 * Returns the number in the one stored format (01xxxxxxxxx), or null when it isn't a valid
 * Egyptian mobile number. Spaces, dashes, +20 and Arabic digits are all accepted.
 */
export function normalizeEgyptianMobile(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = phoneDigits(raw);
  return EGYPT_MOBILE.test(digits) ? digits : null;
}

/** The last 10 digits identify a mobile number regardless of how it was written. */
export function phoneMatchKey(raw: string): string {
  return phoneDigits(raw).slice(-10);
}

export type CustomerFieldError = 'NAME_REQUIRED' | 'NAME_TOO_LONG' | 'PHONE_REQUIRED' | 'PHONE_INVALID' | 'TEXT_TOO_LONG';

export const CUSTOMER_ERROR_MESSAGES: Record<CustomerFieldError | 'DUPLICATE_PHONE' | 'HAS_ORDERS' | 'NOT_FOUND' | 'FORBIDDEN', { ar: string; en: string }> = {
  NAME_REQUIRED: { ar: 'اسم العميل مطلوب', en: 'Customer name is required' },
  NAME_TOO_LONG: { ar: `اسم العميل لازم يكون أقل من ${CUSTOMER_NAME_MAX} حرف`, en: `Customer name must be at most ${CUSTOMER_NAME_MAX} characters` },
  PHONE_REQUIRED: { ar: 'رقم الموبايل مطلوب', en: 'Mobile number is required' },
  PHONE_INVALID: { ar: 'رقم الموبايل غير صحيح، لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015', en: 'Invalid mobile number: it must be 11 digits starting with 010, 011, 012 or 015' },
  TEXT_TOO_LONG: { ar: `العنوان والملاحظات لازم يكونوا أقل من ${CUSTOMER_TEXT_MAX} حرف`, en: `Address and notes must be at most ${CUSTOMER_TEXT_MAX} characters` },
  DUPLICATE_PHONE: { ar: 'رقم الموبايل ده مسجّل لعميل تاني', en: 'This mobile number already belongs to another customer' },
  HAS_ORDERS: { ar: 'مينفعش تحذف العميل ده لأن عنده طلبات', en: 'This customer has orders and cannot be deleted' },
  NOT_FOUND: { ar: 'العميل غير موجود', en: 'Customer not found' },
  FORBIDDEN: { ar: 'ليس لديك صلاحية لهذا الإجراء', en: 'You are not allowed to do this' },
};

export interface CustomerInput {
  name: string;
  phone: string;
  address: string | null;
  notes: string | null;
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Validates and normalizes a create/update body. Phone is always required. */
export function validateCustomerInput(body: unknown): { ok: true; value: CustomerInput } | { ok: false; error: CustomerFieldError } {
  const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const name = cleanText(raw.name).replace(/\s+/g, ' ');
  const rawPhone = cleanText(raw.phone);
  const address = cleanText(raw.address);
  const notes = cleanText(raw.notes);

  if (!name) return { ok: false, error: 'NAME_REQUIRED' };
  if (name.length > CUSTOMER_NAME_MAX) return { ok: false, error: 'NAME_TOO_LONG' };
  if (!rawPhone) return { ok: false, error: 'PHONE_REQUIRED' };

  const phone = normalizeEgyptianMobile(rawPhone);
  if (!phone) return { ok: false, error: 'PHONE_INVALID' };
  if (address.length > CUSTOMER_TEXT_MAX || notes.length > CUSTOMER_TEXT_MAX) return { ok: false, error: 'TEXT_TOO_LONG' };

  return { ok: true, value: { name, phone, address: address || null, notes: notes || null } };
}
