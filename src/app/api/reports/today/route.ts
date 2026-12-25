import { requireManager } from '@/server/auth';
import { db, fetchAll, must } from '@/server/db';
import { env } from '@/server/env';
import { json, route } from '@/server/http';
import { businessDayRange, businessToday } from '@/server/time';
import { TABLE_SECTIONS, sectionOfBill } from '@/lib/tables';

// The manager's report: today's bills and how they were paid, for all tables and for each
// section (Dastarkhan / Upper / Lower; parcels are only in the whole total). It takes no date on purpose:
// other days and months are for the admin only.
export const GET = route(async () => {
  const ctx = await requireManager();
  const day = businessToday(env.timeZone, env.dayStartHour);
  const { start, end } = businessDayRange(day.y, day.m, day.d, env.timeZone, env.dayStartHour);
  type Bill = { total_amount: number; payment_mode: 'cash' | 'upi' | 'card'; table_number: number | null; customer_name: string };
  const bills = await fetchAll<Bill>((from, to) => db()
    .from('bills').select('total_amount, payment_mode, table_number, customer_name')
    .eq('restaurant_id', ctx.restaurantId)
    .gte('created_at', start.toISOString()).lt('created_at', end.toISOString())
    .order('created_at').range(from, to));

  const tables = must(await db().from('restaurant_tables').select('table_number, section').eq('restaurant_id', ctx.restaurantId)) as { table_number: number; section: string }[];
  const sections = Object.fromEntries(tables.map(t => [t.table_number, t.section]));

  const sum = (list: Bill[]) => ({
    bills: list.length,
    amount: Math.round(list.reduce((s, b) => s + (Number(b.total_amount) || 0), 0) * 100) / 100,
  });
  const report = (list: Bill[]) => {
    const paid = (mode: string) => sum(list.filter(b => b.payment_mode === mode));
    return { total: sum(list), upi: paid('upi'), cash: paid('cash'), card: paid('card') };
  };
  return json({
    ...report(bills),
    sections: Object.fromEntries(TABLE_SECTIONS.map(({ value }) => [value,
      report(bills.filter(b => sectionOfBill({ tableNumber: b.table_number, customerName: b.customer_name }, sections) === value))])),
  });
});
