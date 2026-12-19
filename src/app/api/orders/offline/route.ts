import { requireStaffNotKitchen } from '@/server/auth';
import { db, must, rpc } from '@/server/db';
import { getOrder } from '@/server/data';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { resolveOrderTable } from '@/server/orders';
import { broadcast, orderMessages, staffMessage } from '@/server/realtime';
import { tableLabel } from '@/lib/tables';

// "Send to POS" from a captain's Offline Orders (phone), once the internet is back, for a table
// the manager has NOT billed offline. The dishes were already cooked and served during the outage
// (the captain told the kitchen), so they come in as Served: the kitchen is not asked to cook them
// again, and the manager bills the table in normal Billing.
//   POST { clientId, tableNumber | null, place, createdAt, items: [{ menuItemId, name, price, quantity }], notes }
// clientId makes it safe to retry: the same offline order is only ever added once.
export const POST = route(async (req) => {
  const ctx = await requireStaffNotKitchen();
  const body = await readBody(req);

  const clientId = String(body.clientId || '');
  if (!/^[A-Za-z0-9-]{8,80}$/.test(clientId)) throw new ApiError(400, 'Invalid offline order id');

  type RawItem = { menuItemId?: unknown; name?: unknown; price?: unknown; quantity?: unknown };
  const items = (Array.isArray(body.items) ? body.items.slice(0, 100) : []).map((i: RawItem) => ({
    menu_item_id: isUuid(String(i?.menuItemId || '')) ? String(i.menuItemId) : null,
    name: String(i?.name || '').trim().slice(0, 120),
    price: Math.round(Number(i?.price) * 100) / 100,
    quantity: Math.trunc(Number(i?.quantity)),
    notes: '',
  })).filter((i: { name: string; price: number; quantity: number }) =>
    i.name && Number.isFinite(i.price) && i.price >= 0 && i.price <= 100000 && i.quantity >= 1 && i.quantity <= 999);
  if (!items.length) throw new ApiError(400, 'This offline order has no dishes');

  // A menu item deleted since then stays on the order by name only
  const ids = items.map((i: { menu_item_id: string | null }) => i.menu_item_id).filter(Boolean);
  if (ids.length) {
    const known = new Set(((await db().from('menu_items').select('id').eq('restaurant_id', ctx.restaurantId).in('id', ids)).data || []).map(r => r.id));
    items.forEach((i: { menu_item_id: string | null }) => { if (i.menu_item_id && !known.has(i.menu_item_id)) i.menu_item_id = null; });
  }

  // Table (a joined table orders on its main table, like the normal Captain screen)
  let table: { id: string; table_number: number } | null = null;
  const asked = Number(body.tableNumber) || null;
  if (asked) {
    const { mainTable } = await resolveOrderTable(ctx.restaurantId, asked);
    table = must(await db().from('restaurant_tables').select('id, table_number').eq('restaurant_id', ctx.restaurantId).eq('table_number', mainTable).maybeSingle());
    if (!table) throw new ApiError(400, `Table ${tableLabel(asked)} does not exist`);
  }
  const place = String(body.place || '').slice(0, 40);

  const result = await rpc('place_order_once', {
    p: {
      restaurant_id: ctx.restaurantId,
      is_takeaway: !table,
      table_id: table?.id || null,
      table_number: table?.table_number || null,
      customer_id: null,
      customer_code: '',
      customer_name: table ? `Table ${tableLabel(table.table_number)} Guest` : (place || 'Parcel').slice(0, 80),
      customer_phone: '',
      customer_count: 1,
      notes: `Offline order from ${ctx.user.name}${body.notes ? ` · ${String(body.notes).slice(0, 200)}` : ''}`.slice(0, 300),
      takeaway_token: table ? '' : 'Offline',
      waiter_id: ctx.user.id,
      waiter_name: ctx.user.name,
      needs_approval: false,
      items,
      request_key: `offline-ord-${clientId}`.slice(0, 80),
    },
  }) as { order_id: string; created: boolean; duplicate?: boolean };

  let order = (await getOrder(result.order_id, ctx.restaurantId))!;
  if (result.duplicate) return json({ order, duplicate: true });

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
  return json({ order, duplicate: false }, 201);
}, 400);
