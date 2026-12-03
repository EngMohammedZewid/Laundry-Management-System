/**
 * The shop runs on Cairo time. All timestamp columns are `timestamptz`, so the
 * database stores real instants; these helpers turn Cairo calendar days and
 * wall-clock times into those instants (and back), independent of the server's
 * or the browser's own time zone. Egypt observes DST, so offsets are never hard-coded.
 */
export const BUSINESS_TIMEZONE = 'Africa/Cairo';

const YMD_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const HM_PATTERN = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: BUSINESS_TIMEZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function wallClockParts(instant: Date) {
  const parts = partsFormatter.formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value || 0);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

/** Offset of Cairo from UTC at the given instant, in milliseconds. */
function businessOffsetMs(instant: Date): number {
  const p = wallClockParts(instant);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The Cairo calendar day (YYYY-MM-DD) that contains the instant. */
export function businessDateKey(instant: Date = new Date()): string {
  const p = wallClockParts(instant);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/**
 * The instant at which Cairo wall-clock time reads `ymd hh:mm[:ss]`.
 * Returns null for malformed input.
 */
export function businessDateTimeToInstant(ymd: string, time: string = '00:00'): Date | null {
  const dateMatch = YMD_PATTERN.exec(ymd.trim());
  const timeMatch = HM_PATTERN.exec(time.trim());
  if (!dateMatch || !timeMatch) return null;

  const [year, month, day] = [Number(dateMatch[1]), Number(dateMatch[2]), Number(dateMatch[3])];
  const [hour, minute, second] = [Number(timeMatch[1]), Number(timeMatch[2]), Number(timeMatch[3] || 0)];
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;

  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const check = new Date(wallAsUtc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;

  // Two passes settle the offset even right next to a DST switch.
  let instant = wallAsUtc - businessOffsetMs(new Date(wallAsUtc));
  instant = wallAsUtc - businessOffsetMs(new Date(instant));
  return new Date(instant);
}

/** Adds whole days to a YYYY-MM-DD key. */
export function addDaysToDateKey(ymd: string, days: number): string {
  const match = YMD_PATTERN.exec(ymd);
  if (!match) return ymd;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return date.toISOString().slice(0, 10);
}

/** [start, end) instants of the Cairo day `ymd` (default: today in Cairo). */
export function businessDayBounds(ymd: string = businessDateKey()): { start: Date; end: Date } {
  const start = businessDateTimeToInstant(ymd) as Date;
  const end = businessDateTimeToInstant(addDaysToDateKey(ymd, 1)) as Date;
  return { start, end };
}
