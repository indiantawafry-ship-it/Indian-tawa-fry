import { requireManager } from '@/server/auth';
import { billOrder } from '@/server/billing';
import { db, must } from '@/server/db';
import { BILL_SELECT } from '@/server/data';
import { env } from '@/server/env';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { billDoc } from '@/server/mappers';
import { businessDayRange, parseDateParam } from '@/server/time';

export const GET = route(async (req) => {
  const ctx = await requireManager();
  let q = db().from('bills').select(BILL_SELECT).eq('restaurant_id', ctx.restaurantId);
  const date = req.nextUrl.searchParams.get('date');
  if (date) {
    const d = parseDateParam(date);
    if (!d) throw new ApiError(400, 'Invalid date');
    const { start, end } = businessDayRange(d.y, d.m, d.d, env.timeZone, env.dayStartHour);
    q = q.gte('created_at', start.toISOString()).lt('created_at', end.toISOString());
  }
  const rows = must(await q.order('created_at', { ascending: false }).limit(200));
  return json(rows.map(billDoc));
});

// Generate the bill for an order at the POS (admin / cashier only — waiters don't bill).
// Payment is collected by staff (cash / UPI / card); an optional discount (% or ₹) comes off
// the food amount before GST.
export const POST = route(async (req) => {
  const ctx = await requireManager();
  const { orderId, paymentMode, discount, noGst, customerName } = await readBody(req);
  if (!orderId) throw new ApiError(400, 'orderId is required');
  if (!isUuid(orderId)) throw new ApiError(404, 'Order not found');

  const result = await billOrder({
    orderId,
    restaurant: ctx.restaurant,
    paymentMode,
    // undefined -> today's discount from Settings; null -> no discount
    discount: discount === undefined ? undefined : (discount || null),
    // "No GST (family visit)" ticked on the Generate Bill screen
    noGst: noGst === true,
    customerName,
    user: ctx.user,
  });

  return json(result.bill, 201);
}, 400);
