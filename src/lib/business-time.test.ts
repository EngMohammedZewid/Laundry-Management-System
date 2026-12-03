import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addDaysToDateKey,
  businessDateKey,
  businessDateTimeToInstant,
  businessDayBounds,
} from './business-time';
import { formatDateTime } from './utils';
import { TIMESTAMPTZ_MIGRATION_SQL } from '@/db/timestamptz-migration';

describe('business time (Africa/Cairo)', () => {
  it('maps Cairo winter wall-clock time to UTC+2', () => {
    expect(businessDateTimeToInstant('2026-12-03', '19:45')?.toISOString()).toBe('2026-12-03T17:45:00.000Z');
  });

  it('maps Cairo summer wall-clock time to UTC+3 (DST)', () => {
    expect(businessDateTimeToInstant('2026-07-15', '09:30')?.toISOString()).toBe('2026-07-15T06:30:00.000Z');
  });

  it('finds the Cairo day of an instant, not the UTC day', () => {
    expect(businessDateKey(new Date('2026-12-03T22:30:00Z'))).toBe('2026-12-04');
    expect(businessDateKey(new Date('2026-12-03T21:59:00Z'))).toBe('2026-12-03');
  });

  it('gives [start, end) bounds of a Cairo day', () => {
    const { start, end } = businessDayBounds('2026-12-03');
    expect(start.toISOString()).toBe('2026-12-02T22:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-03T22:00:00.000Z');
  });

  it('rejects malformed input', () => {
    expect(businessDateTimeToInstant('2026-02-30')).toBeNull();
    expect(businessDateTimeToInstant('2026-12-03', '25:00')).toBeNull();
    expect(businessDateTimeToInstant('03/12/2026')).toBeNull();
  });

  it('adds days across month ends', () => {
    expect(addDaysToDateKey('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('formats instants in Cairo time regardless of the machine time zone', () => {
    expect(formatDateTime(new Date('2026-12-03T17:45:00Z'), 'en')).toContain('07:45 PM');
  });
});

describe('timestamptz migration', () => {
  it('keeps the runtime copy identical to the migration file', () => {
    const file = readFileSync(path.resolve(import.meta.dirname, '../../migrations/0006_timestamptz_everywhere.sql'), 'utf8');
    expect(file.replace(/\r\n/g, '\n')).toBe(TIMESTAMPTZ_MIGRATION_SQL);
  });
});
