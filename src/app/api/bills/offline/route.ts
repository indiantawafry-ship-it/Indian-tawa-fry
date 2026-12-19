import { requireManager } from '@/server/auth';
import { db, must, rpc } from '@/server/db';
import { getBill } from '@/server/data';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { billOrder, PAYMENT_MODES } from '@/server/billing';

// Upload of a bill made on the manager PC while the internet was down (Offline Billing).
//   POST { clientId, offlineRef: "OFF-3", createdAt, paymentMode, place: "T1.2" | "Parcel",
//          items: [{ menuItemId, name, price, quantity }],
//          discount: { type: 'percent' | 'amount', value, reason } | null, noGst: boolean }
// It becomes a counter order + bill through the normal billing, so Reports, GST and Bill History
// count it, dated when it was made. clientId makes it safe to retry: one bill per clientId.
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
