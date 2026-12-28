import { requireManager } from '@/server/auth';
import { db } from '@/server/db';
import { getBill } from '@/server/data';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { broadcast, staffMessage } from '@/server/realtime';
import { PAYMENT_MODES } from '@/server/billing';

// Admin: record how the customer actually paid a billed order (cash / card / UPI).
// Reports and the Excel download read the payment mode from the bill.
//   PUT { paymentMode: 'cash' | 'upi' | 'card' }
//   PUT { paymentMode: 'both', upiAmount, cashAmount }   the two parts must add up to the bill
export const PUT = route(async (req, { id }) => {
  const ctx = await requireManager();
  const { paymentMode, upiAmount, cashAmount } = await readBody(req);
  const mode = String(paymentMode || '').toLowerCase();
  const both = mode === 'both';
  if (!both && !PAYMENT_MODES.includes(mode)) throw new ApiError(400, 'Choose cash, UPI or both as the payment mode');
  if (!isUuid(id)) throw new ApiError(404, 'Order not found');

  let splitUpi: number | null = null;
  let total: number | null = null;
  if (both) {
    const { data: current, error: readError } = await db().from('bills').select('total_amount')
      .eq('order_id', id).eq('restaurant_id', ctx.restaurantId).maybeSingle();
    if (readError) throw new ApiError(400, readError.message);
    if (!current) throw new ApiError(404, 'This order has no bill yet. Generate the bill first.');
    total = Number(current.total_amount);
    const paise = (v: unknown) => Math.round(Number(v) * 100);
    const [upi, cash] = [paise(upiAmount), paise(cashAmount)];
    if (!(upi > 0) || !(cash > 0)) throw new ApiError(400, 'Enter both the UPI and the cash amount');
    if (upi + cash !== paise(total)) throw new ApiError(400, `UPI and cash together must be ₹${total}`);
    splitUpi = upi / 100;
  }

  // A bill paid both ways is kept as cash with its UPI part
  const save = (values: Record<string, unknown>) => {
    let q = db().from('bills').update(values).eq('order_id', id).eq('restaurant_id', ctx.restaurantId);
    if (total !== null) q = q.eq('total_amount', total); // the bill was not edited meanwhile
    return q.select('id').maybeSingle();
  };
  let { data, error } = await save({ payment_mode: both ? 'cash' : mode, split_upi: splitUpi });
  if (error && /split_upi/.test(error.message)) {
    // The database does not have the split field yet: one method still works as before
    if (both) throw new ApiError(400, 'Cash + UPI needs the "split payment" SQL in Supabase first.');
    ({ data, error } = await save({ payment_mode: mode }));
  }
  if (error) throw new ApiError(400, error.message);
  if (!data && both) throw new ApiError(409, 'This bill was just changed. Close this and try again.');
  if (!data) throw new ApiError(404, 'This order has no bill yet. Generate the bill first.');

  const bill = await getBill(data.id, ctx.restaurantId);
  await broadcast([staffMessage(ctx.restaurantId, 'bill-updated', bill)]);
  return json(bill);
}, 400);
