import { describe, expect, it } from 'vitest';
import { businessDateKey, businessDayRange, businessToday } from '../src/server/time';
import { businessInstant, cleanDayStartHour } from '../src/lib/business-day';
import { receiptDate } from '../src/components/billing/receipt';

// India: IST = UTC+5:30. "2026-12-01T19:00+05:30" is 1 Dec 7 PM in the restaurant.
const ist = (s: string) => new Date(`${s}+05:30`);
const TZ = 'Asia/Kolkata';

describe('business day (restaurant open till 6 AM)', () => {
  it('the night after midnight still belongs to the evening before', () => {
    expect(businessDateKey(ist('2026-12-01T13:00:00'), TZ, 6)).toBe('2026-12-01'); // 1 PM
    expect(businessDateKey(ist('2026-12-01T23:59:00'), TZ, 6)).toBe('2026-12-01');
    expect(businessDateKey(ist('2026-12-02T00:10:00'), TZ, 6)).toBe('2026-12-01'); // after midnight
    expect(businessDateKey(ist('2026-12-02T05:59:59'), TZ, 6)).toBe('2026-12-01');
    expect(businessDateKey(ist('2026-12-02T06:00:00'), TZ, 6)).toBe('2026-12-02'); // new day at 6 AM
  });

  it('"today" stays on 1 Dec until 6 AM on 2 Dec', () => {
    expect(businessToday(TZ, 6, ist('2026-12-02T03:30:00'))).toEqual({ y: 2026, m: 12, d: 1 });
    expect(businessToday(TZ, 6, ist('2026-12-02T06:01:00'))).toEqual({ y: 2026, m: 12, d: 2 });
  });

  it('a business day runs from 6 AM to 6 AM next morning', () => {
    const { start, end } = businessDayRange(2026, 12, 1, TZ, 6);
    expect(start.toISOString()).toBe(ist('2026-12-01T06:00:00').toISOString());
    expect(end.toISOString()).toBe(ist('2026-12-02T06:00:00').toISOString());
  });

  it('the night of 31 Dec stays in December / the old year', () => {
    expect(businessDateKey(ist('2027-01-01T02:00:00'), TZ, 6)).toBe('2026-12-31');
    expect(businessDayRange(2027, 1, 1, TZ, 6).start.toISOString()).toBe(ist('2027-01-01T06:00:00').toISOString());
  });

  it('day start 0 = plain calendar days (as before)', () => {
    expect(businessDateKey(ist('2026-12-02T00:10:00'), TZ, 0)).toBe('2026-12-02');
  });

  it('bad settings fall back to 6 AM', () => {
    expect(cleanDayStartHour('abc')).toBe(6);
    expect(cleanDayStartHour(15)).toBe(6);
    expect(cleanDayStartHour(4)).toBe(4);
    expect(businessInstant(ist('2026-12-02T05:00:00'), 6).toISOString()).toBe(ist('2026-12-01T23:00:00').toISOString());
  });
});

describe('printed bill date', () => {
  it('is the real date, also after midnight', () => {
    process.env.TZ = TZ;
    expect(receiptDate(ist('2026-12-04T00:15:00'))).toBe('04-Dec-2026');
    expect(receiptDate(ist('2026-12-03T23:50:00'))).toBe('03-Dec-2026');
  });
});
