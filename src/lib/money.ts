const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;

export interface NormalizedAmount {
  normalized: string;
  cents: number;
}

export function normalizeMoneyInput(value: unknown): NormalizedAmount | null {
  if (value === null || value === undefined) return null;

  const raw = String(value).trim();
  if (!AMOUNT_PATTERN.test(raw)) return null;

  const [wholePart, decimalPart = ''] = raw.split('.');
  const twoDecimals = decimalPart.padEnd(2, '0').slice(0, 2);
  const normalized = `${stripLeadingZeros(wholePart)}.${twoDecimals}`;

  try {
    const whole = Number(stripLeadingZeros(wholePart));
    const decimals = Number(twoDecimals || '0');
    if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(decimals)) {
      return null;
    }

    const cents = (whole * 100) + decimals;
    if (!Number.isSafeInteger(cents)) {
      return null;
    }

    return { normalized, cents };
  } catch {
    return null;
  }
}

export function isPositiveAmount(value: NormalizedAmount): boolean {
  return value.cents > 0;
}

export function isNonNegativeAmount(value: NormalizedAmount): boolean {
  return value.cents >= 0;
}

export function compareNormalizedAmounts(a: string, b: string): number {
  const aParsed = normalizeMoneyInput(a);
  const bParsed = normalizeMoneyInput(b);

  if (!aParsed || !bParsed) {
    throw new Error('Invalid normalized monetary amount comparison');
  }

  if (aParsed.cents === bParsed.cents) return 0;
  return aParsed.cents > bParsed.cents ? 1 : -1;
}

function stripLeadingZeros(value: string): string {
  const normalized = value.replace(/^0+(?=\d)/, '');
  return normalized.length === 0 ? '0' : normalized;
}
