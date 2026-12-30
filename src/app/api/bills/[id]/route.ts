import { requireManager } from '@/server/auth';
import { db, rpc } from '@/server/db';
import { getBill, getOrder } from '@/server/data';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { broadcast, staffMessage } from '@/server/realtime';
import { billDiscount, computeTotals } from '@/lib/billing-math';
import { billedPrice, billLines, lineKey } from '@/lib/bill-lines';
import { normaliseDiscount } from '@/server/billing';
import { storedCustomerName } from '@/server/customer-name';
import { isOfflineName } from '@/lib/tables';
/* eslint-disable @typescript-eslint/no-explicit-any */

export const GET = route(async (_req, { id }) => {
  const ctx = await requireManager();
  const bill = await getBill(id, ctx.restaurantId);
  if (!bill) throw new ApiError(404, 'Bill not found');
  // The original populated orderId with the order document
  const order = await getOrder(bill.orderId, ctx.restaurantId);
  return json({ ...bill, orderId: order || bill.orderId });
});

// Bill History → "Edit & Print" (admin / manager): change the dishes of a generated bill.
//   PUT { items: [{ name, quantity, price? , menuItemId? }], expectedUpdatedAt }
//   optional: customerName (the name printed on the bill)
//   optional: discount { type: 'percent' | 'amount', value, reason } (null = no discount), noGst
// The SAME bill is updated (same Bill No, same order): no new bill. A dish already on the bill
// keeps its billed price (`price` says which line, when a dish is there at two prices); a dish added from the menu gets today's menu price. Without `discount`
// / `noGst` the bill keeps its discount and GST rate, worked out again on the new amount.
export const PUT = route(async (req, { id }) => {
  const ctx = await requireManager();
  if (!isUuid(id)) throw new ApiError(404, 'Bill not found');
  const bill = await getBill(id, ctx.restaurantId);
  if (!bill) throw new ApiError(404, 'Bill not found');
  const body = await readBody(req);

  const wanted = Array.isArray(body.items) ? body.items.slice(0, 200) : [];
  if (!wanted.length) throw new ApiError(400, 'A bill needs at least one dish');

  // Prices: what the bill already charged for that dish, else the menu price
  const onBill = billLines(bill.items);
  const menuIds = wanted.map((w: any) => w.menuItemId).filter((x: unknown) => isUuid(x));
  const menu = menuIds.length
    ? ((await db().from('menu_items').select('id, name, price').eq('restaurant_id', ctx.restaurantId).in('id', menuIds)).data || [])
    : [];
  const merged = new Map<string, { name: string; quantity: number; price: number }>();
  for (const w of wanted) {
    const quantity = Number(w?.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) throw new ApiError(400, 'Quantity must be 1 to 999');
    const fromMenu = isUuid(w?.menuItemId) ? menu.find((m: any) => m.id === w.menuItemId) : null;
    const name = String(fromMenu?.name ?? w?.name ?? '').trim().slice(0, 120);
    if (!name) throw new ApiError(400, 'Dish name missing');
    const billed = billedPrice(onBill, name, w?.price);
    if (billed.onBill && billed.price === null) {
      throw new ApiError(409, `${name} is on this bill at two prices. Refresh the page and edit the bill again.`);
    }
    const price = billed.price ?? (fromMenu ? Number(fromMenu.price) : NaN);
    if (!Number.isFinite(price) || price < 0) throw new ApiError(400, `"${name}" is not on the menu`);
    const key = lineKey(name, price);
    const cur = merged.get(key);
    if (cur) cur.quantity += quantity;
    else merged.set(key, { name, quantity, price });
  }
  const items = [...merged.values()];

  // The discount: the one sent from the screen, else the bill's own
  const oldDiscount = bill.discountType === 'percent' || bill.discountType === 'amount'
    ? { type: bill.discountType, value: Number(bill.discountValue), reason: bill.discountReason || '' }
    : null;
  const chosen = body.discount === undefined ? oldDiscount : normaliseDiscount(body.discount);
  // GST: "No GST" makes it 0 %; turned back on, a bill made without GST gets the Settings rate
  const settingsGst = ctx.restaurant.gst_rate === null || ctx.restaurant.gst_rate === undefined ? 5 : Number(ctx.restaurant.gst_rate);
  const oldGst = Number(bill.gstRate) || 0;
  const gstRate = body.noGst === true ? 0 : body.noGst === false ? (oldGst > 0 ? oldGst : settingsGst) : oldGst;

  // Same maths as generating a bill: discount on the food amount, then GST
  const subtotal = Math.round(items.reduce((n, i) => n + i.price * i.quantity, 0) * 100) / 100;
  const discount = chosen
    ? billDiscount(subtotal, chosen)
    : body.discount === undefined ? Math.min(subtotal, Number(bill.discountAmount) || 0) : 0; // old bills: a ₹ amount only
  const totals = computeTotals(subtotal, gstRate, discount);
  const sameDiscount = JSON.stringify(chosen) === JSON.stringify(oldDiscount) && gstRate === oldGst;

  // The customer's name. A bill made offline keeps its table in that field: never replaced.
  const newName = body.customerName === undefined || isOfflineName(bill.customerName) ? bill.customerName : storedCustomerName(body.customerName, bill);
  const nameChanged = newName !== bill.customerName;
  const sameLines = JSON.stringify(items.map(i => [lineKey(i.name, i.price), i.quantity]).sort())
    === JSON.stringify(onBill.map(i => [lineKey(i.name, i.price), i.quantity]).sort());
  const saveName = async () => {
    let q = db().from('bills').update({ customer_name: newName }).eq('id', bill._id).eq('restaurant_id', ctx.restaurantId);
    // Only the name changes: the bill must still be the one on the screen
    if (nameOnly && typeof body.expectedUpdatedAt === 'string' && body.expectedUpdatedAt) q = q.eq('updated_at', body.expectedUpdatedAt);
    const { data, error } = await q.select('id');
    if (error) throw new ApiError(400, error.message);
    if (!data?.length) throw new ApiError(409, 'This bill was just changed by someone else. Close it and open it again.');
    await db().from('orders').update({ customer_name: newName }).eq('id', bill.orderId).eq('restaurant_id', ctx.restaurantId);
  };
  // Only the name: the amounts are not touched and the bill is not marked as Edited
  const nameOnly = nameChanged && sameLines && sameDiscount;

  if (!nameOnly) try {
    const p = {
      bill_id: bill._id,
      restaurant_id: ctx.restaurantId,
      expected_updated_at: typeof body.expectedUpdatedAt === 'string' ? body.expectedUpdatedAt : '',
      items,
      subtotal: totals.subtotal,
      discount_amount: totals.discountAmount,
      gst_amount: totals.gstAmount,
      total_amount: totals.totalAmount,
      edited_by_name: ctx.user.name || '',
      discount_type: chosen?.type || '',
      discount_value: chosen?.value || 0,
      discount_reason: chosen?.reason || '',
      gst_rate: gstRate,
    };
    try {
      await rpc('edit_bill2', { p });
    } catch (err) {
      // Before the Edit Bill Discount SQL is run, dish-only edits still work as before
      const missing = /PGRST202|Could not find the function/i.test(err instanceof Error ? err.message : '');
      if (!missing) throw err;
      if (!sameDiscount) throw new ApiError(400, 'Run the Edit Bill Discount SQL in Supabase first.');
      await rpc('edit_bill', { p });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('BILL_NOT_FOUND')) throw new ApiError(404, 'Bill not found');
    if (msg.includes('BILL_CHANGED')) throw new ApiError(409, 'This bill was just changed by someone else. Close it and open it again.');
    if (msg.includes('BILL_EMPTY')) throw new ApiError(400, 'A bill needs at least one dish');
    if (/edit_bill|PGRST202|Could not find the function/i.test(msg)) throw new ApiError(400, 'Run the Edit Bill SQL in Supabase first.');
    throw err;
  }

  if (nameChanged) await saveName();

  const updated = await getBill(bill._id, ctx.restaurantId);
  await broadcast([staffMessage(ctx.restaurantId, 'bill-updated', updated)]);
  return json(updated);
}, 400);
