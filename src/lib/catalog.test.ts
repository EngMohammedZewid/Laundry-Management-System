import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG_MIGRATION_SQL } from '@/db/catalog-migration';
import { cleanName, findMissingPrices, nameKey, validateBilingualNames, validatePrice } from './catalog';

describe('validatePrice', () => {
  it.each([
    ['40', '40.00'],
    [40, '40.00'],
    ['12.5', '12.50'],
    ['0.25', '0.25'],
    [' 99.99 ', '99.99'],
    ['٤٥', '45.00'],
    ['٤٥٫٥', '45.50'],
    ['45,5', '45.50'],
    ['100000', '100000.00'],
  ])('accepts %j as %s', (raw, expected) => {
    expect(validatePrice(raw)).toEqual({ ok: true, price: expected });
  });

  it.each([
    ['0', 'PRICE_NOT_POSITIVE'],
    [0, 'PRICE_NOT_POSITIVE'],
    ['0.00', 'PRICE_NOT_POSITIVE'],
    ['-5', 'PRICE_INVALID'],
    ['', 'PRICE_INVALID'],
    ['abc', 'PRICE_INVALID'],
    ['1.234', 'PRICE_INVALID'],
    [null, 'PRICE_INVALID'],
    [undefined, 'PRICE_INVALID'],
    [Number.NaN, 'PRICE_INVALID'],
    ['100000.01', 'PRICE_TOO_HIGH'],
  ])('rejects %j with %s', (raw, error) => {
    expect(validatePrice(raw)).toEqual({ ok: false, error });
  });
});

describe('names', () => {
  it('trims and collapses spaces, and compares without case or spacing', () => {
    expect(cleanName('  غسيل   و  كي ')).toBe('غسيل و كي');
    expect(nameKey(' Dry  Cleaning')).toBe(nameKey('dry cleaning'));
    expect(cleanName(42)).toBe('');
  });

  it('requires both languages and enforces the length limit', () => {
    expect(validateBilingualNames({ nameAr: ' قميص ', nameEn: 'Shirt' }, 255)).toEqual({ ok: true, nameAr: 'قميص', nameEn: 'Shirt' });
    expect(validateBilingualNames({ nameAr: '', nameEn: 'Shirt' }, 255)).toEqual({ ok: false, error: 'NAME_AR_REQUIRED' });
    expect(validateBilingualNames({ nameAr: 'قميص', nameEn: '   ' }, 255)).toEqual({ ok: false, error: 'NAME_EN_REQUIRED' });
    expect(validateBilingualNames({ nameAr: 'a'.repeat(101), nameEn: 'b' }, 100)).toEqual({ ok: false, error: 'NAME_TOO_LONG' });
    expect(validateBilingualNames(null, 255)).toEqual({ ok: false, error: 'NAME_AR_REQUIRED' });
  });
});

describe('findMissingPrices', () => {
  const services = [{ id: 1, isActive: true }, { id: 2, isActive: true }, { id: 3, isActive: false }];
  const items = [{ id: 10, isActive: true }, { id: 11, isActive: true }, { id: 12, isActive: false }];

  it('flags active pairs with no row, but not pairs marked not offered or involving inactive ones', () => {
    const pricing = [
      { serviceId: 1, itemId: 10, isOffered: true },
      { serviceId: 1, itemId: 11, isOffered: false },
      { serviceId: 2, itemId: 10, isOffered: true },
    ];
    expect(findMissingPrices(services, items, pricing)).toEqual([{ serviceId: 2, itemId: 11 }]);
  });

  it('flags every pair of a new item', () => {
    expect(findMissingPrices(services, items, [])).toHaveLength(4);
  });
});

describe('catalog migration', () => {
  it('keeps the startup copy identical to migrations/0008', () => {
    const file = readFileSync(path.resolve(import.meta.dirname, '../../migrations/0008_catalog_categories_and_pricing.sql'), 'utf8');
    expect(file.replace(/\r\n/g, '\n')).toBe(CATALOG_MIGRATION_SQL);
  });
});
