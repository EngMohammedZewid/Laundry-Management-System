import { describe, expect, it } from 'vitest';
import { normalizeEgyptianMobile, phoneMatchKey, toAsciiDigits, validateCustomerInput } from './customer-validation';

describe('normalizeEgyptianMobile', () => {
  it.each([
    ['01232276554', '01232276554'],
    ['0123 227 6554', '01232276554'],
    ['0123-227-6554', '01232276554'],
    ['+201232276554', '01232276554'],
    ['00201232276554', '01232276554'],
    ['201232276554', '01232276554'],
    ['1232276554', '01232276554'],
    ['٠١٢٣٢٢٧٦٥٥٤', '01232276554'],
    ['۰۱۲۳۲۲۷۶۵۵۴', '01232276554'],
    ['01012345678', '01012345678'],
    ['01112345678', '01112345678'],
    ['01512345678', '01512345678'],
  ])('accepts %s as %s', (raw, expected) => {
    expect(normalizeEgyptianMobile(raw)).toBe(expected);
  });

  it.each([
    [''],
    ['0123'],
    ['012322765541'],
    ['01332276554'],
    ['02232276554'],
    ['abc'],
    ['0123227655x'],
  ])('rejects %s', (raw) => {
    expect(normalizeEgyptianMobile(raw)).toBeNull();
  });
});

describe('phoneMatchKey', () => {
  it('gives the same key however the number is written', () => {
    const keys = ['01232276554', '+20 123 227 6554', '٠١٢٣٢٢٧٦٥٥٤'].map(phoneMatchKey);
    expect(new Set(keys).size).toBe(1);
  });
});

describe('toAsciiDigits', () => {
  it('converts Arabic-Indic digits and keeps everything else', () => {
    expect(toAsciiDigits('رقم ٠١٢-٣')).toBe('رقم 012-3');
  });
});

describe('validateCustomerInput', () => {
  it('trims, collapses spaces in the name and normalizes the phone', () => {
    expect(validateCustomerInput({ name: '  على   ابراهيم ', phone: '+20 123 227 6554', address: ' ', notes: '' })).toEqual({
      ok: true,
      value: { name: 'على ابراهيم', phone: '01232276554', address: null, notes: null },
    });
  });

  it.each([
    [{ name: '   ', phone: '01232276554' }, 'NAME_REQUIRED'],
    [{ name: 'a'.repeat(256), phone: '01232276554' }, 'NAME_TOO_LONG'],
    [{ name: 'Ali', phone: '' }, 'PHONE_REQUIRED'],
    [{ name: 'Ali' }, 'PHONE_REQUIRED'],
    [{ name: 'Ali', phone: '12345' }, 'PHONE_INVALID'],
    [{ name: 'Ali', phone: '01232276554', notes: 'x'.repeat(1001) }, 'TEXT_TOO_LONG'],
    [null, 'NAME_REQUIRED'],
  ])('rejects %j with %s', (body, error) => {
    expect(validateCustomerInput(body)).toEqual({ ok: false, error });
  });

  it('ignores non-string fields instead of crashing', () => {
    expect(validateCustomerInput({ name: 42, phone: 1232276554 })).toEqual({ ok: false, error: 'NAME_REQUIRED' });
  });
});
