import { requireStaffNotKitchen } from '@/server/auth';
import { db, must, rpc } from '@/server/db';
import { getOrder } from '@/server/data';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { resolveOrderTable } from '@/server/orders';
import { openingTable } from '@/server/order-lock';
import { clearBillRequest } from '@/server/bill-request';
import { broadcast, orderMessages, staffMessage } from '@/server/realtime';
import { priceFromMenu, type OfflineItem } from '@/lib/offline-prices';
import { canOpenOrder } from '@/lib/my-order';
import { tableLabel } from '@/lib/tables';

// "Send to POS" from a captain's Offline Orders (phone), once the internet is back, for a table
// the manager has NOT billed offline. The dishes were already cooked and served during the outage
// (the captain told the kitchen), so they come in as Served: the kitchen is not asked to cook them
// again, and the manager bills the table in normal Billing.
//   POST { clientId, tableNumber | null, place, createdAt, items: [{ menuItemId, name, price, quantity }], notes,
//          (the prices are not used: the server takes them from the menu)
//          linkedOrderId: the online order the table already had (or null) }
// clientId makes it safe to retry: the same offline order is only ever added once.
export const POST = route(async (req) => {
  const ctx = await requireStaffNotKitchen();
  const body = await readBody(req);

  const clientId = String(body.clientId || '');
  if (!/^[A-Za-z0-9-]{8,80}$/.test(clientId)) throw new ApiError(400, 'Invalid offline order id');

  type RawItem = { menuItemId?: unknown; name?: unknown; price?: unknown; quantity?: unknown };
  let items: OfflineItem[] = (Array.isArray(body.items) ? body.items.slice(0, 100) : []).map((i: RawItem) => ({
    menu_item_id: isUuid(String(i?.menuItemId || '')) ? String(i.menuItemId) : null,
    name: String(i?.name || '').trim().slice(0, 120),
    price: Math.round(Number(i?.price) * 100) / 100,
    quantity: Math.trunc(Number(i?.quantity)),
    notes: '',
  })).filter((i: { name: string; price: number; quantity: number }) =>
    i.name && Number.isFinite(i.price) && i.price >= 0 && i.price <= 100000 && i.quantity >= 1 && i.quantity <= 999);
  if (!items.length) throw new ApiError(400, 'This offline order has no dishes');

  // Name and price always come from the menu, never from the phone (as in a normal order)
  const menu = (must(await db().from('menu_items').select('id, name, price').eq('restaurant_id', ctx.restaurantId)) || []) as { id: string; name: string; price: number }[];
  const priced = priceFromMenu(items, menu);
  if (priced.missing.length) {
    throw new ApiError(400, `Not on the menu any more: ${priced.missing.slice(0, 5).join(', ')}. Ask the manager to add ${priced.missing.length > 1 ? 'them' : 'it'} to the menu, then send again.`);
  }
  items = priced.items;

  // Where the dishes go. They are only ever added to an order that is provably the same table's:
  //  - the online order this table had (linkedOrderId), if it is still open at its table -> that order
  //  - no online order, and the table is free now -> a new order for the table
  //  - otherwise (that order was billed / cancelled, or the table has a different order now, e.g.
  //    new guests) -> a SEPARATE order, clearly labelled, so it never mixes into someone else's bill
  const place = String(body.place || '').slice(0, 40);
  const linkedId = isUuid(String(body.linkedOrderId || '')) ? String(body.linkedOrderId) : null;
  let table: { id: string; table_number: number; current_order_id: string | null; status: string } | null = null;
  let separate = false;
  let reason = '';
  if (linkedId) {
    const linked = must(await db().from('orders').select('id, status, table_id, table_number, order_number, order_type, waiter_id')
      .eq('id', linkedId).eq('restaurant_id', ctx.restaurantId).maybeSingle()) as { id: string; status: string; table_id: string | null; table_number: number | null; order_number: number; order_type: string; waiter_id: string | null } | null;
    if (linked && linked.status === 'completed' && body.force !== true) {
      // Billed already: most likely the manager's offline bill had these dishes too. Never add
      // them again on our own; the captain decides (force: true = they were NOT on that bill)
      const bill = must(await db().from('bills').select('bill_number, daily_bill_number, offline_ref').eq('order_id', linked.id).maybeSingle()) as { bill_number: number; daily_bill_number: number | null; offline_ref: string | null } | null;
      const which = bill ? `Bill ${bill.daily_bill_number ?? bill.bill_number}${bill.offline_ref ? ` (${bill.offline_ref}, made offline)` : ''}` : 'a bill';
      throw new ApiError(409, `Order #${linked.order_number} of this table was already billed: ${which}. If these dishes were on that bill, tap Billed. Only if they were NOT, send them as a separate order.`, 'LINKED_BILLED');
    }
    if (linked && !['completed', 'cancelled'].includes(linked.status) && !canOpenOrder({ waiterId: linked.waiter_id }, ctx.user)) {
      // Never added to another captain's order; the food was served, so it still has to be billed
      separate = true;
      reason = `order #${linked.order_number} is with another captain`;
    } else if (linked && !['completed', 'cancelled'].includes(linked.status) && linked.table_id) {
      table = must(await db().from('restaurant_tables').select('id, table_number, current_order_id, status').eq('id', linked.table_id).maybeSingle());
      if (!table || table.current_order_id !== linked.id) { table = null; separate = true; reason = `order #${linked.order_number} is no longer on its table`; }
    } else {
      separate = true;
      reason = !linked ? 'its online order was not found' : linked.status === 'completed' ? `order #${linked.order_number} was already billed`
        : linked.status === 'cancelled' ? `order #${linked.order_number} was cancelled` : `order #${linked.order_number} is a parcel`;
    }
  } else {
    const asked = Number(body.tableNumber) || null;
    if (asked) {
      const { mainTable } = await resolveOrderTable(ctx.restaurantId, asked);
      table = must(await db().from('restaurant_tables').select('id, table_number, current_order_id, status').eq('restaurant_id', ctx.restaurantId).eq('table_number', mainTable).maybeSingle());
      if (!table) throw new ApiError(400, `Table ${tableLabel(asked)} does not exist`);
      if (table.current_order_id) { table = null; separate = true; reason = 'the table has another order now'; }
    }
  }

  const label = place || (body.tableNumber ? `${tableLabel(Number(body.tableNumber))}` : 'Parcel');
  const send = () => rpc('place_order_once', {
    p: {
      restaurant_id: ctx.restaurantId,
      is_takeaway: !table,
      table_id: table?.id || null,
      table_number: table?.table_number || null,
      customer_id: null,
      customer_code: '',
      customer_name: table ? `Table ${tableLabel(table.table_number)} Guest` : (separate ? `Offline · ${label}` : label).slice(0, 80),
      customer_phone: '',
      customer_count: 1,
      notes: `Offline order from ${ctx.user.name}${separate ? ` (separate: ${reason})` : ''}${body.notes ? ` · ${String(body.notes).slice(0, 160)}` : ''}`.slice(0, 300),
      takeaway_token: table ? '' : (separate ? `Offline ${label}` : 'Offline').slice(0, 20),
      waiter_id: ctx.user.id,
      waiter_name: ctx.user.name,
      needs_approval: false,
      items,
      request_key: `offline-ord-${clientId}`.slice(0, 80),
    },
  }) as Promise<{ order_id: string; created: boolean; duplicate?: boolean }>;
  const result = table ? await openingTable(ctx, table.id, send) : await send();

  let order = (await getOrder(result.order_id, ctx.restaurantId))!;
  if (result.duplicate) return json({ order, duplicate: true, separate: order.orderType === 'takeaway' && Boolean(body.tableNumber) });

  if (!result.created) await clearBillRequest(order._id);

  // The dishes just added were already served during the outage
  const batch = result.created ? null : order.batchCount || 1;
  let q = db().from('order_items').update({ started: true, ready: true, served: true, served_at: new Date().toISOString() })
    .eq('order_id', order._id).eq('served', false);
  if (batch) q = q.eq('batch_number', batch);
  const { error } = await q;
  if (error && /started/.test(error.message)) {
    // database without the "dish started" field yet
    let q2 = db().from('order_items').update({ ready: true, served: true, served_at: new Date().toISOString() }).eq('order_id', order._id).eq('served', false);
    if (batch) q2 = q2.eq('batch_number', batch);
    await q2;
  }
  const { count: left } = await db().from('order_items').select('id', { count: 'exact', head: true }).eq('order_id', order._id).eq('served', false);
  if ((left ?? 0) === 0 && order.status !== 'served') {
    await rpc('update_order_status', { p_order_id: order._id, p_restaurant_id: ctx.restaurantId, p_status: 'served' });
  }

  order = (await getOrder(order._id, ctx.restaurantId))!;
  await broadcast([...orderMessages('order-updated', order), staffMessage(ctx.restaurantId, 'table-updated')]);
  return json({ order, duplicate: false, separate, reason }, 201);
}, 400);
