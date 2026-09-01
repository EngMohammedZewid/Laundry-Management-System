export const normalizeItemUnitPrice = (value: string | number | null | undefined): number => {
  if (value === null || value === undefined || value === '') {
    return 0;
  }

  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value));
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 0;
  }

  return parsed;
};

export const resolveOrderItemUnitPrice = ({
  configuredPrice,
  requestedUnitPrice,
  isAdminUser,
}: {
  configuredPrice: number;
  requestedUnitPrice?: string | number | null;
  isAdminUser: boolean;
}): number => {
  const normalizedConfiguredPrice = Number.isFinite(configuredPrice) ? configuredPrice : 0;
  const normalizedRequested = typeof requestedUnitPrice === 'number'
    ? requestedUnitPrice
    : Number.parseFloat(String(requestedUnitPrice ?? ''));

  if (isAdminUser) {
    if (Number.isFinite(normalizedRequested) && normalizedRequested >= 0) {
      return normalizedRequested;
    }
    return normalizedConfiguredPrice;
  }

  return normalizedConfiguredPrice;
};

export const computeItemTotal = (quantity: number, unitPrice: number): number => {
  const safeQuantity = Number.isFinite(quantity) ? quantity : 0;
  const safeUnitPrice = Number.isFinite(unitPrice) ? unitPrice : 0;
  return safeQuantity * safeUnitPrice;
};
