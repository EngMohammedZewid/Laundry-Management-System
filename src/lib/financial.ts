import { BUSINESS_TIMEZONE } from './business-time';

export { BUSINESS_TIMEZONE };

export type FinancialRangePreset = 'today' | 'last7' | 'thisMonth' | 'previousMonth' | 'custom';

export interface FinancialDateRange {
  preset: FinancialRangePreset;
  startDate: string;
  endDate: string;
  startTimestamp: string;
  endTimestamp: string;
  timezone: string;
}

const SUPPORTED_PRESETS: FinancialRangePreset[] = ['today', 'last7', 'thisMonth', 'previousMonth', 'custom'];

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseYmd(value: string | null): { year: number; month: number; day: number } | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }

  return { year, month, day };
}

function addDays(ymd: string, days: number): string {
  const parsed = parseYmd(ymd);
  if (!parsed) return ymd;
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  date.setUTCDate(date.getUTCDate() + days);
  return formatYmd(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function getTodayInBusinessTimezone(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const parts = formatter.formatToParts(new Date());
  const year = Number(parts.find((part) => part.type === 'year')?.value || 0);
  const month = Number(parts.find((part) => part.type === 'month')?.value || 0);
  const day = Number(parts.find((part) => part.type === 'day')?.value || 0);
  return formatYmd(year, month, day);
}

function firstDayOfMonth(ymd: string): string {
  const parsed = parseYmd(ymd);
  if (!parsed) return ymd;
  return formatYmd(parsed.year, parsed.month, 1);
}

function shiftMonth(ymd: string, delta: number): string {
  const parsed = parseYmd(ymd);
  if (!parsed) return ymd;
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, 1));
  date.setUTCMonth(date.getUTCMonth() + delta);
  return formatYmd(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

function toTimestampStart(ymd: string): string {
  return `${ymd} 00:00:00`;
}

function toTimestampEndExclusive(ymd: string): string {
  return `${ymd} 00:00:00`;
}

export function resolveFinancialDateRange(searchParams: URLSearchParams, forceToday: boolean = false): FinancialDateRange {
  const rawPreset = String(searchParams.get('preset') || 'today');
  const preset = forceToday
    ? 'today'
    : (SUPPORTED_PRESETS.includes(rawPreset as FinancialRangePreset) ? (rawPreset as FinancialRangePreset) : 'today');

  const today = getTodayInBusinessTimezone();

  let startDate = today;
  let endDate = today;

  if (preset === 'today') {
    startDate = today;
    endDate = today;
  } else if (preset === 'last7') {
    startDate = addDays(today, -6);
    endDate = today;
  } else if (preset === 'thisMonth') {
    startDate = firstDayOfMonth(today);
    endDate = today;
  } else if (preset === 'previousMonth') {
    startDate = shiftMonth(firstDayOfMonth(today), -1);
    endDate = addDays(firstDayOfMonth(today), -1);
  } else {
    const customStart = parseYmd(searchParams.get('startDate'));
    const customEnd = parseYmd(searchParams.get('endDate'));
    if (customStart && customEnd) {
      const normalizedStart = formatYmd(customStart.year, customStart.month, customStart.day);
      const normalizedEnd = formatYmd(customEnd.year, customEnd.month, customEnd.day);
      startDate = normalizedStart <= normalizedEnd ? normalizedStart : normalizedEnd;
      endDate = normalizedStart <= normalizedEnd ? normalizedEnd : normalizedStart;
    }
  }

  const endDateExclusive = addDays(endDate, 1);

  return {
    preset,
    startDate,
    endDate,
    startTimestamp: toTimestampStart(startDate),
    endTimestamp: toTimestampEndExclusive(endDateExclusive),
    timezone: BUSINESS_TIMEZONE,
  };
}

export type PaymentMethodGroup = 'cash' | 'bank' | 'wallet' | 'other' | 'none';

export function normalizePaymentMethodGroup(raw: string | null | undefined): PaymentMethodGroup {
  const normalized = String(raw || '').trim().toLowerCase();
  if (!normalized) return 'none';
  if (normalized === 'cash') return 'cash';
  if (normalized === 'wallet') return 'wallet';
  if (normalized === 'transfer' || normalized === 'instapay' || normalized === 'bank_transfer' || normalized === 'bank') {
    return 'bank';
  }
  return 'other';
}

export function isManagementRole(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'manager';
}

export function isCashierRole(role: string | null | undefined): boolean {
  return role === 'cashier';
}
