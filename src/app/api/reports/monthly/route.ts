import { requireAdmin } from '@/server/auth';
import { db, fetchAll } from '@/server/db';
import { env } from '@/server/env';
import { json, route } from '@/server/http';
import { businessDateKey, businessDayRange, businessToday } from '@/server/time';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Revenue and bills per month of a year, by BUSINESS day: the night of the 31st after midnight
// (before the day-start hour, e.g. 6 AM) still belongs to that month.
export const GET = route(async (req) => {
  const ctx = await requireAdmin(); // admin only: the manager sees day-to-day reports only
  const tz = env.timeZone;
  const h = env.dayStartHour;
  const year = parseInt(req.nextUrl.searchParams.get('year') || '', 10) || businessToday(tz, h).y;
  const start = businessDayRange(year, 1, 1, tz, h).start;
  const end = businessDayRange(year + 1, 1, 1, tz, h).start;

  const bills = await fetchAll<{ created_at: string; total_amount: number }>((from, to) => db()
    .from('bills').select('created_at, total_amount')
    .eq('restaurant_id', ctx.restaurantId)
    .gte('created_at', start.toISOString()).lt('created_at', end.toISOString())
    .order('created_at').range(from, to));

  const monthlyData = MONTHS.map(month => ({ month, revenue: 0, orders: 0 }));
  for (const b of bills) {
    const m = Number(businessDateKey(b.created_at, tz, h).slice(5, 7)) - 1;
    monthlyData[m].revenue += Number(b.total_amount) || 0;
    monthlyData[m].orders += 1;
  }
  monthlyData.forEach(r => { r.revenue = Math.round(r.revenue * 100) / 100; });
  return json({ year, monthlyData });
});
