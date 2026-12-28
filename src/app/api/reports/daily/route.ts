import { requireAdmin } from '@/server/auth';
import { db, fetchAll, rpc } from '@/server/db';
import { BILL_SELECT } from '@/server/data';
import { env } from '@/server/env';
import { json, route } from '@/server/http';
import { billDoc } from '@/server/mappers';
import { paidBy } from '@/lib/payments';
import { businessDayRange, businessToday, parseDateParam } from '@/server/time';
/* eslint-disable @typescript-eslint/no-explicit-any */

export const GET = route(async (req) => {
  const ctx = await requireAdmin(); // admin only
  const tz = env.timeZone;
  // "2026-10-27" is a business day (e.g. 6 AM to 6 AM next morning) in the restaurant's timezone
  const day = parseDateParam(req.nextUrl.searchParams.get('date')) || businessToday(tz, env.dayStartHour);
  const { start, end } = businessDayRange(day.y, day.m, day.d, tz, env.dayStartHour);

  const [summary, bills] = await Promise.all([
    rpc<any>('report_daily', { p_restaurant_id: ctx.restaurantId, p_start: start.toISOString(), p_end: end.toISOString() }),
    fetchAll((from, to) => db().from('bills').select(BILL_SELECT)
      .eq('restaurant_id', ctx.restaurantId)
      .gte('created_at', start.toISOString()).lt('created_at', end.toISOString())
      .order('created_at').range(from, to)),
  ]);

  const n = (v: unknown) => Number(v || 0);
  const docs = bills.map(billDoc);
  return json({
    date: start.toISOString(),
    totalRevenue: n(summary.totalRevenue),
    totalDiscount: n(summary.totalDiscount),
    totalGst: n(summary.totalGst),
    totalOrders: n(summary.totalOrders),
    completedOrders: n(summary.completedOrders),
    topItems: (summary.topItems || []).map((t: any) => ({ name: t.name, quantity: n(t.quantity), revenue: n(t.revenue) })),
    paymentBreakdown: {
      cash: paidBy(docs, 'cash').amount,
      upi: paidBy(docs, 'upi').amount,
      card: paidBy(docs, 'card').amount,
    },
    bills: docs,
  });
});
