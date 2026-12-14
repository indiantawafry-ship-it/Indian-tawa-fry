import { requireAdmin } from '@/server/auth';
import { db, fetchAll } from '@/server/db';
import { env } from '@/server/env';
import { ApiError, json, route } from '@/server/http';
import { businessDateKey, businessDayRange, businessToday, parseDateParam } from '@/server/time';

// Monthly report: bill amount per BUSINESS day (6 AM to 6 AM) from one date to another.
//   GET ?from=2026-12-01&to=2026-12-31   (default: this month so far)
// Only days with a bill are returned.
export const GET = route(async (req) => {
  const ctx = await requireAdmin(); // admin only: the manager sees day-to-day reports only
  const tz = env.timeZone;
  const h = env.dayStartHour;
  const today = businessToday(tz, h);
  const read = (name: string, fallback: typeof today) => {
    const value = req.nextUrl.searchParams.get(name);
    if (!value) return fallback;
    const day = parseDateParam(value);
    if (!day) throw new ApiError(400, 'Choose a correct date.');
    return day;
  };
  const first = read('from', { ...today, d: 1 });
  const last = read('to', today);
  const start = businessDayRange(first.y, first.m, first.d, tz, h).start;
  const end = businessDayRange(last.y, last.m, last.d, tz, h).end;
  if (start >= end) throw new ApiError(400, 'The From date must be before the To date.');

  const bills = await fetchAll<{ created_at: string; total_amount: number }>((from, to) => db()
    .from('bills').select('created_at, total_amount')
    .eq('restaurant_id', ctx.restaurantId)
    .gte('created_at', start.toISOString()).lt('created_at', end.toISOString())
    .order('created_at').range(from, to));

  const days = new Map<string, { date: string; bills: number; revenue: number }>();
  for (const b of bills) {
    const date = businessDateKey(b.created_at, tz, h); // YYYY-MM-DD
    const row = days.get(date) || { date, bills: 0, revenue: 0 };
    row.bills += 1;
    row.revenue = Math.round((row.revenue + (Number(b.total_amount) || 0)) * 100) / 100;
    days.set(date, row);
  }
  return json({ days: [...days.values()] });
});
