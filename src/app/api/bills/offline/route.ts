import { requireManager } from '@/server/auth';
import { db, must, rpc } from '@/server/db';
import { getBill, getOrderRow } from '@/server/data';
import { orderDoc } from '@/server/mappers';
import { broadcast, orderMessages, staffMessage } from '@/server/realtime';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { billOrder, PAYMENT_MODES } from '@/server/billing';
import { tableLabel } from '@/lib/tables';

// Upload of a bill made on the manager PC while the internet was down (Offline Billing).
//   POST { clientId, offlineRef: "OFF-3", createdAt, paymentMode, place: "T1.2" | "Parcel",
//          items: [{ menuItemId, name, price, quantity }],
//          discount: { type: 'percent' | 'amount', value, reason } | null, noGst: boolean }
// It becomes a counter order + bill through the normal billing, so Reports, GST and Bill History
// count it, dated when it was made. clientId makes it safe to retry: one bill per clientId.
//
// linkedOrderId: the bill is for a table that had an ONLINE order before the internet went (the
// manager picked it from "Running orders"). Then the bill closes THAT order instead of making a
// new one: the dishes added offline join it (as served) and it is billed, which frees the table.
// It only does this when it is certain the paper bill covers the order: the order is still open
// and every dish on it is on the paper bill. Otherwise it changes nothing and answers 409
// OFFLINE_CONFLICT with the reason, and the PC asks the manager what to do (force: true then
// uploads it as a separate counter bill and leaves the order as it is).
export const POST = route(async (req) => {
  const ctx = await requireManager();
  const body = await readBody(req);

  const clientId = String(body.clientId || '');
  if (!/^[A-Za-z0-9-]{8,80}$/.test(clientId)) throw new ApiError(400, 'Invalid offline bill id');
  const paymentMode = String(body.paymentMode || '').toLowerCase();
  if (!PAYMENT_MODES.includes(paymentMode)) throw new ApiError(400, 'Choose cash, UPI or card as the payment mode');
  const offlineRef = String(body.offlineRef || '').slice(0, 20);
  const place = String(body.place || '').slice(0, 30);
  const made = new Date(String(body.createdAt || ''));
  const createdAt = Number.isFinite(made.getTime()) && made.getTime() <= Date.now() + 5 * 60_000 ? made.toISOString() : new Date().toISOString();

  // Already uploaded (a retry after a lost answer): return the same bill
  const existing = must(await db().from('bills').select('id').eq('restaurant_id', ctx.restaurantId).eq('client_id', clientId).maybeSingle()) as { id: string } | null;
  if (existing) return json({ bill: await getBill(existing.id, ctx.restaurantId), duplicate: true });

  // The dishes at the prices printed on the paper bill
  const raw = Array.isArray(body.items) ? body.items.slice(0, 100) : [];
  type RawItem = { menuItemId?: unknown; name?: unknown; price?: unknown; quantity?: unknown };
  const items = raw.map((i: RawItem) => ({
    menu_item_id: isUuid(String(i?.menuItemId || '')) ? String(i.menuItemId) : null,
    name: String(i?.name || '').trim().slice(0, 120),
    price: Math.round(Number(i?.price) * 100) / 100,
    quantity: Math.trunc(Number(i?.quantity)),
    notes: '',
  })).filter((i: { name: string; price: number; quantity: number }) =>
    i.name && Number.isFinite(i.price) && i.price >= 0 && i.price <= 100000 && i.quantity >= 1 && i.quantity <= 999);
  if (!items.length) throw new ApiError(400, 'This offline bill has no items');

  // A menu item deleted since then is kept on the bill by name only
  const ids = items.map((i: { menu_item_id: string | null }) => i.menu_item_id).filter(Boolean);
  if (ids.length) {
    const known = new Set(((await db().from('menu_items').select('id').eq('restaurant_id', ctx.restaurantId).in('id', ids)).data || []).map(r => r.id));
    items.forEach((i: { menu_item_id: string | null }) => { if (i.menu_item_id && !known.has(i.menu_item_id)) i.menu_item_id = null; });
  }

  const linkedId = isUuid(String(body.linkedOrderId || '')) && body.force !== true ? String(body.linkedOrderId) : null;
  if (linkedId) {
    const billId = await closeLinkedOrder({ ctx, linkedId, clientId, items, paymentMode, body });
    must(await db().from('bills').update({ client_id: clientId, offline_ref: offlineRef, created_at: createdAt }).eq('id', billId).select('id'));
    const bill = await getBill(billId, ctx.restaurantId);
    return json({ bill, duplicate: false, closedOrder: true }, 201);
  }

  // 1) A counter order (never a table: the table may have a new order by now). The request key
  //    makes a second upload of the same bill return this same order.
  const placed = await rpc('place_order_once', {
    p: {
      restaurant_id: ctx.restaurantId,
      is_takeaway: true,
      table_id: null,
      table_number: null,
      customer_id: null,
      customer_code: '',
      customer_name: `Offline bill${place ? ` · ${place}` : ''}`.slice(0, 80),
      customer_phone: '',
      customer_count: 1,
      notes: `Made offline on the manager PC (${offlineRef || clientId})`,
      takeaway_token: offlineRef,
      waiter_id: ctx.user.id,
      waiter_name: ctx.user.name,
      needs_approval: false,
      items,
      request_key: `offline-${clientId}`.slice(0, 80),
    },
  }) as { order_id: string };

  // 2) Bill it with the normal billing, with the discount / No GST given on the offline bill
  const d = body.discount && typeof body.discount === 'object' ? body.discount : null;
  let billId: string;
  try {
    const { bill } = await billOrder({
      orderId: placed.order_id, restaurant: ctx.restaurant, paymentMode,
      discount: d ? { type: d.type, value: d.value, reason: d.reason } : null,
      noGst: body.noGst === true,
      user: ctx.user,
    });
    billId = bill._id;
  } catch (err) {
    // A retry that raced the first upload: the order is billed already
    const billed = must(await db().from('bills').select('id').eq('order_id', placed.order_id).maybeSingle()) as { id: string } | null;
    if (!billed) throw err;
    billId = billed.id;
  }

  // 3) Mark it as the offline bill and date it when it was made (reports go by this date)
  must(await db().from('bills').update({ client_id: clientId, offline_ref: offlineRef, created_at: createdAt }).eq('id', billId).select('id'));
  await db().from('orders').update({ created_at: createdAt }).eq('id', placed.order_id);

  return json({ bill: await getBill(billId, ctx.restaurantId), duplicate: false }, 201);
}, 400);

type Ctx = Awaited<ReturnType<typeof requireManager>>;
type BillItem = { menu_item_id: string | null; name: string; price: number; quantity: number };
const keyOf = (i: { menu_item_id?: string | null; name: string; price: number | string }) =>
  `${i.menu_item_id || i.name.trim().toLowerCase()}|${Number(i.price).toFixed(2)}`;
const conflict = (message: string) => new ApiError(409, message, 'OFFLINE_CONFLICT');

// Close the table's online order with this offline bill. Returns the bill id.
async function closeLinkedOrder({ ctx, linkedId, clientId, items, paymentMode, body }: {
  ctx: Ctx; linkedId: string; clientId: string; items: BillItem[]; paymentMode: string; body: Record<string, unknown>;
}): Promise<string> {
  const row = await getOrderRow(linkedId, ctx.restaurantId);
  if (!row) throw conflict('Its online order was not found (deleted?).');
  const order = orderDoc(row);
  const ref = `order #${order.orderNumber}${order.tableNumber ? ` (T${tableLabel(order.tableNumber)})` : ''}`;
  if (order.status === 'completed') throw conflict(`${ref} was already billed online. Check Bill History before uploading this bill.`);
  if (order.status === 'cancelled') throw conflict(`${ref} was cancelled online.`);
  if (order.status === 'awaiting') throw conflict(`${ref} is waiting for a captain to accept it.`);

  // Every dish on the order must be on the paper bill (more on the bill = dishes added offline)
  const onBill = new Map<string, BillItem & { quantity: number }>();
  items.forEach(i => {
    const k = keyOf(i);
    const f = onBill.get(k);
    if (f) f.quantity += i.quantity; else onBill.set(k, { ...i });
  });
  const onOrder = new Map<string, { name: string; quantity: number }>();
  order.items.forEach((i: { menuItemId?: string | null; name: string; price: number; quantity: number }) => {
    const k = keyOf({ menu_item_id: i.menuItemId, name: i.name, price: i.price });
    const f = onOrder.get(k);
    if (f) f.quantity += i.quantity; else onOrder.set(k, { name: i.name, quantity: i.quantity });
  });
  const missing: string[] = [];
  onOrder.forEach((o, k) => {
    const b = onBill.get(k)?.quantity || 0;
    if (b < o.quantity) missing.push(`${o.quantity - b} × ${o.name}`);
  });
  if (missing.length) {
    throw conflict(`${ref} has dishes that are not on this paper bill: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}. They were probably added online after the internet went, or removed from the bill.`);
  }
  const extras = [...onBill.entries()]
    .map(([k, b]) => ({ ...b, quantity: b.quantity - (onOrder.get(k)?.quantity || 0) }))
    .filter(b => b.quantity > 0);

  // One upload at a time for this bill (a second, overlapping upload waits and retries)
  const claim = await db().from('order_request_keys')
    .insert({ request_key: `offline-close-${clientId}`.slice(0, 80), restaurant_id: ctx.restaurantId, order_id: linkedId });
  if (claim.error) {
    const done = must(await db().from('bills').select('id').eq('restaurant_id', ctx.restaurantId).eq('client_id', clientId).maybeSingle()) as { id: string } | null;
    if (done) return done.id;
    throw new ApiError(503, 'This bill is being uploaded already. It will finish by itself.');
  }

  try {
    // Dishes added offline join the order as a new round, already served
    if (extras.length) {
      const nextBatch = (order.batchCount || 1) + 1;
      const maxPos = Math.max(0, ...row.order_items.map((i: { position: number }) => i.position || 0));
      const now = new Date().toISOString();
      const rows = extras.map((e, n) => ({
        order_id: linkedId, position: maxPos + 1 + n, menu_item_id: e.menu_item_id, name: e.name, price: e.price,
        quantity: e.quantity, notes: 'Added offline', served: true, served_at: now, ready: true, started: true, batch_number: nextBatch,
      }));
      let ins = await db().from('order_items').insert(rows);
      if (ins.error && /started/.test(ins.error.message)) ins = await db().from('order_items').insert(rows.map(r => { const c: Record<string, unknown> = { ...r }; delete c.started; return c; }));
      if (ins.error) throw new ApiError(500, ins.error.message);
      must(await db().from('orders').update({ batch_count: nextBatch }).eq('id', linkedId).select('id'));
      must(await db().rpc('recalc_order_total', { p_order_id: linkedId }));
    }

    const d = body.discount && typeof body.discount === 'object' ? body.discount as { type?: unknown; value?: unknown; reason?: unknown } : null;
    const { bill } = await billOrder({
      orderId: linkedId, restaurant: ctx.restaurant, paymentMode,
      discount: d ? { type: d.type, value: d.value, reason: d.reason } : null,
      noGst: body.noGst === true,
      user: ctx.user,
    });
    const closed = orderDoc((await getOrderRow(linkedId, ctx.restaurantId))!);
    await broadcast([...orderMessages('order-updated', closed), staffMessage(ctx.restaurantId, 'table-updated'), staffMessage(ctx.restaurantId, 'bill-created')]).catch(() => {});
    return bill._id;
  } catch (err) {
    // Let a later retry try again
    await db().from('order_request_keys').delete().eq('request_key', `offline-close-${clientId}`.slice(0, 80));
    throw err;
  }
}
