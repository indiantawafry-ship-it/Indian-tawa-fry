import { requireManager } from '@/server/auth';
import { db, fetchAll } from '@/server/db';
import { env } from '@/server/env';
import { json, route } from '@/server/http';
import { businessDayRange, businessToday } from '@/server/time';

// The manager's report: today's bills and how they were paid. It takes no date on purpose:
// other days and months are for the admin only.
export const GET = route(async () => {
  const ctx = await requireManager();
  const day = businessToday(env.timeZone, env.dayStartHour);
  const { start, end } = businessDayRange(day.y, day.m, day.d, env.timeZone, env.dayStartHour);
  const bills = await fetchAll<{ total_amount: number; payment_mode: 'cash' | 'upi' | 'card' }>((from, to) => db()
    .from('bills').select('total_amount, payment_mode')
    .eq('restaurant_id', ctx.restaurantId)
    .gte('created_at', start.toISOString()).lt('created_at', end.toISOString())
    .order('created_at').range(from, to));

  const sum = (list: typeof bills) => ({
    bills: list.length,
    amount: Math.round(list.reduce((s, b) => s + (Number(b.total_amount) || 0), 0) * 100) / 100,
  });
  const paid = (mode: string) => sum(bills.filter(b => b.payment_mode === mode));
  return json({ total: sum(bills), upi: paid('upi'), cash: paid('cash'), card: paid('card') });
});
