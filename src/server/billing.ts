import 'server-only';
import { billDiscount, computeTotals, PAYMENT_MODES } from '@/lib/billing-math';
import { db, rpc } from './db';
import { ApiError } from './http';
import { getBill, getOrder, getOrderRow } from './data';
import { orderDoc } from './mappers';
import { broadcast, orderMessages, staffMessage } from './realtime';
import type { RestaurantRow, StaffRow } from './auth';
import { storedCustomerName } from './customer-name';
import { env } from './env';
import { businessToday } from './time';

// Today's BUSINESS date in the restaurant's timezone, e.g. "2026-10-28" (day-wise bill numbers,
// discount days). With a 6 AM day start, 2 Dec 01:30 is still "2026-12-01".
export const localDay = () => {
  const { y, m, d } = businessToday(env.timeZone, env.dayStartHour);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

export { computeTotals, PAYMENT_MODES };

const BILL_ERRORS: Record<string, [number, string]> = {
  ORDER_NOT_FOUND: [404, 'Order not found'],
  ALREADY_BILLED: [409, 'This order is already billed or cancelled'],
  ORDER_CHANGED: [409, 'This order was changed while the bill was being generated. Please check it and try again.'],
  NO_ITEMS: [400, 'This order has no items'],
  BILL_EXISTS: [409, 'A bill already exists for this order'],
};

const sqlError = (err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  const key = Object.keys(BILL_ERRORS).find(k => msg.includes(k));
  if (key) return new ApiError(BILL_ERRORS[key][0], BILL_ERRORS[key][1]);
  if (msg.includes('bills_order_id_key')) return new ApiError(409, BILL_ERRORS.BILL_EXISTS[1]);
  return err;
};

/**
 * Bills an order from the POS: applies the discount, records payment, closes the order and
 * frees the table (and any tables joined to it).
 * The totals are worked out here; the write happens atomically in the bill_order SQL function,
 * which re-checks the order version and status under row locks.
 *
 * discount: { type: 'percent' | 'amount', value, reason } from the cashier, null for none.
 * When it is not sent at all, today's discount from Settings (if any) is applied.
 */
export async function billOrder({ orderId, restaurant, paymentMode, discount, noGst = false, customerName, user }: {
  orderId: string;
  restaurant: RestaurantRow;
  paymentMode: unknown;
  discount?: { type?: unknown; value?: unknown; reason?: unknown } | null;
  // "No GST (family visit)": this bill is made with GST 0 %
  noGst?: boolean;
  // The name typed on the Billing page; not sent = the order's own name
  customerName?: unknown;
  user: StaffRow;
}) {
  const mode = String(paymentMode || '').toLowerCase();
  if (!PAYMENT_MODES.includes(mode)) throw new ApiError(400, 'Choose cash, UPI or card as the payment mode');

  // One read of the order and its items, so the totals and `version` describe the same state
  const row = await getOrderRow(orderId, restaurant.id);
  if (!row) throw new ApiError(404, 'Order not found');
  const order = orderDoc(row);
  const version: number = row.version;
  if (['completed', 'cancelled'].includes(order.status)) throw new ApiError(409, 'This order is already billed or cancelled');
  if (order.status === 'awaiting') throw new ApiError(409, 'Accept this order first (it is waiting for a captain).');
  if (!order.items.length) throw new ApiError(400, 'This order has no items');

  const subtotal = order.totalAmount;
  const gstRate = noGst ? 0 : restaurant.gst_rate === null || restaurant.gst_rate === undefined ? 5 : Number(restaurant.gst_rate);
  const chosen = discount === undefined ? await todaysDiscount(restaurant.id) : normaliseDiscount(discount);
  const totals = computeTotals(subtotal, gstRate, billDiscount(subtotal, chosen));

  // Tables merged into this one are freed by billing, so note them first ("1.2 + 11.1")
  const joinedTables = order.tableNumber
    ? ((await db().from('restaurant_tables').select('table_number').eq('restaurant_id', restaurant.id)
        .eq('merged_into', order.tableNumber).order('table_number')).data || []).map(t => Number(t.table_number))
    : [];

  let result: { bill_id: string };
  try {
    result = await rpc('bill_order', {
      p: {
        order_id: order._id,
        restaurant_id: restaurant.id,
        expected_version: version,
        payment_mode: mode,
        reward_row_id: null,
        subtotal: totals.subtotal,
        discount_amount: totals.discountAmount,
        gst_rate: totals.gstRate,
        gst_amount: totals.gstAmount,
        total_amount: totals.totalAmount,
        award_stamp: false,
        billed_by: user.id,
        billed_by_name: user.name || '',
        bill_day: localDay(),
      },
    });
  } catch (err) {
    throw sqlError(err);
  }

  // How the discount was given (10 % / ₹100) and why, and the merged tables, for the receipt
  const extra: Record<string, unknown> = {};
  if (chosen && totals.discountAmount > 0) Object.assign(extra, { discount_type: chosen.type, discount_value: chosen.value, discount_reason: chosen.reason });
  if (joinedTables.length) extra.joined_tables = joinedTables;
  const name = customerName === undefined ? order.customerName : storedCustomerName(customerName, order);
  if (name !== order.customerName) {
    extra.customer_name = name;
    const { error } = await db().from('orders').update({ customer_name: name }).eq('id', order._id);
    if (error) console.error('Could not save the customer name on the order:', error.message);
  }
  if (Object.keys(extra).length) {
    const { error } = await db().from('bills').update(extra).eq('id', result.bill_id);
    if (error) console.error('Could not save the bill details:', error.message);
  }

  const bill = await getBill(result.bill_id, restaurant.id);
  const closedOrder = await getOrder(order._id, restaurant.id);

  await broadcast([
    ...(closedOrder ? orderMessages('order-status-updated', closedOrder) : []),
    staffMessage(restaurant.id, 'table-updated'),
    staffMessage(restaurant.id, 'bill-created', bill),
  ]);

  return { bill: bill! };
}

type Discount = { type: 'percent' | 'amount'; value: number; reason: string };

export function normaliseDiscount(d: { type?: unknown; value?: unknown; reason?: unknown } | null): Discount | null {
  if (!d) return null;
  const type = d.type === 'percent' || d.type === 'amount' ? d.type : null;
  const value = Number(d.value);
  if (!type || !Number.isFinite(value) || value <= 0) return null;
  if (type === 'percent' && value > 100) throw new ApiError(400, 'A discount cannot be more than 100%');
  return { type, value: Math.round(value * 100) / 100, reason: String(d.reason || '').trim().slice(0, 80) };
}

// The % offer from Settings that runs today (From <= today <= To), if any.
export async function todaysDiscount(restaurantId: string): Promise<Discount | null> {
  const today = localDay();
  const { data } = await db().from('discount_days').select('percent, reason')
    .eq('restaurant_id', restaurantId).lte('day', today).gte('end_day', today)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  return data ? { type: 'percent', value: Number(data.percent), reason: data.reason || '' } : null;
}
