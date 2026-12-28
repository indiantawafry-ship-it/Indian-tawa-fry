import { requireManager } from '@/server/auth';
import { db, fetchAll, must } from '@/server/db';
import { env } from '@/server/env';
import { json, route } from '@/server/http';
import { businessDayRange, businessToday } from '@/server/time';
import { paidBy, paymentOf } from '@/lib/payments';
import { sectionOfBill, tableOfBill, typedGuestName } from '@/lib/tables';

// The manager's report: today's bills, how they were paid, and the list of them with the
// section (Dastarkhan / Upper / Lower) of each. It takes no date on purpose: other days and
// months are for the admin only.
export const GET = route(async () => {
  const ctx = await requireManager();
  const day = businessToday(env.timeZone, env.dayStartHour);
  const { start, end } = businessDayRange(day.y, day.m, day.d, env.timeZone, env.dayStartHour);
  type Bill = {
    id: string; bill_number: number; daily_bill_number: number | null; total_amount: number; payment_mode: 'cash' | 'upi' | 'card'; split_upi?: number | null;
    table_number: number | null; joined_tables: number[] | null; customer_name: string; takeaway_token: string; created_at: string;
  };
  const [bills, tables] = await Promise.all([
    fetchAll<Bill>((from, to) => db()
      .from('bills').select('*')
      .eq('restaurant_id', ctx.restaurantId)
      .gte('created_at', start.toISOString()).lt('created_at', end.toISOString())
      .order('created_at').range(from, to)),
    db().from('restaurant_tables').select('table_number, section').eq('restaurant_id', ctx.restaurantId).then(must),
  ]);
  const sections = Object.fromEntries(tables.map(t => [t.table_number, t.section]));

  const sum = (list: Bill[]) => ({
    bills: list.length,
    amount: Math.round(list.reduce((s, b) => s + (Number(b.total_amount) || 0), 0) * 100) / 100,
  });
  const payments = bills.map(b => ({ ...paymentOf(b.total_amount, b.payment_mode, b.split_upi), totalAmount: Number(b.total_amount) || 0 }));
  return json({
    total: sum(bills), upi: paidBy(payments, 'upi'), cash: paidBy(payments, 'cash'), card: paidBy(payments, 'card'),
    // Newest first
    list: bills.map((b, i) => {
      const bill = { tableNumber: b.table_number, customerName: b.customer_name };
      return {
        id: b.id,
        billNo: b.daily_bill_number ?? b.bill_number,
        tables: [tableOfBill(bill), ...(b.joined_tables || []).map(Number)].filter(Boolean),
        section: sectionOfBill(bill, sections),
        parcel: b.takeaway_token || '',
        customer: /^Offline/.test(b.customer_name) ? '' : typedGuestName(b.customer_name),
        amount: Number(b.total_amount) || 0,
        ...payments[i],
        createdAt: b.created_at,
      };
    }).reverse(),
  });
});
