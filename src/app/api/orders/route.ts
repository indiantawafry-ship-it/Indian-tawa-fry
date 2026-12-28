import { ApiError, json, readBody, route } from '@/server/http';
import { requireStaff } from '@/server/auth';
import { db, must, rpc } from '@/server/db';
import { ACTIVE_STATUSES_FILTER, ORDER_SELECT, getOrder } from '@/server/data';
import { orderDoc } from '@/server/mappers';
import { checkForTable, joinedTablesByMain, priceItems, resolveOrderTable, restoreItemTables } from '@/server/orders';
import { broadcast, orderMessages, staffMessage } from '@/server/realtime';
import { toPositiveInt } from '@/server/validate';
import { lockedStub, openingTable } from '@/server/order-lock';
import { clearBillRequest } from '@/server/bill-request';
import { canOpenOrder } from '@/lib/my-order';
import { paymentOf } from '@/lib/payments';
import { tableLabel } from '@/lib/tables';
/* eslint-disable @typescript-eslint/no-explicit-any */

// List orders (staff only)
export const GET = route(async (req) => {
  const ctx = await requireStaff();
  const sp = req.nextUrl.searchParams;
  let q = db().from('orders').select(ORDER_SELECT).eq('restaurant_id', ctx.restaurantId);

  if (sp.get('active') === 'true') {
    q = q.not('status', 'in', ACTIVE_STATUSES_FILTER);
  } else if (sp.get('status')) {
    q = q.eq('status', String(sp.get('status')));
  }
  if (sp.get('tableNumber')) {
    const n = parseInt(sp.get('tableNumber')!, 10);
    q = Number.isFinite(n) ? q.eq('table_number', n) : q.is('table_number', null);
  }
  if (sp.get('orderType')) q = q.eq('order_type', String(sp.get('orderType')));

  const rows = must(await q.order('created_at', { ascending: false }).order('position', { referencedTable: 'order_items' }).limit(100));
  // Tables merged into each order's table ("T1.2 + T11.1")
  const joined = await joinedTablesByMain(ctx.restaurantId);
  const all = rows.map(orderDoc).map(o => ({
    ...o,
    joinedTables: (o.tableNumber && joined.get(o.tableNumber)) || [],
  }));
  const orders = all.filter(o => canOpenOrder(o, ctx.user));
  // A captain is only told that another captain's table is running
  const others = sp.get('active') === 'true'
    ? all.filter(o => o.orderType !== 'takeaway' && !canOpenOrder(o, ctx.user)).map(lockedStub)
    : [];

  // Attach the bill of each billed order (Bill No + how it was paid) for the Orders screen
  const billed = orders.filter(o => o.status === 'completed').map(o => o._id);
  const bills = billed.length
    ? must(await db().from('bills').select('*')
        .eq('restaurant_id', ctx.restaurantId).in('order_id', billed)) as any[]
    : [];
  const byOrder = new Map(bills.map(b => [b.order_id, b]));
  return json([...others, ...orders.map(o => {
    const b = byOrder.get(o._id);
    return b
      ? { ...o, bill: { _id: b.id, billNumber: b.bill_number, dailyBillNumber: b.daily_bill_number ?? null, ...paymentOf(b.total_amount, b.payment_mode, b.split_upi), totalAmount: Number(b.total_amount) } }
      : o;
  })]);
});

// Create an order. Only staff (captain / waiter, manager, admin) take orders: guests can
// read the menu from the table QR but cannot order themselves.
// A dine-in table has one open order at a time; new items are appended as a new batch.
export const POST = route(async (req) => {
  const ctx = await requireStaff();
  const body = await readBody(req);

  if (ctx.user.role === 'kitchen') {
    throw new ApiError(403, 'This account cannot place orders');
  }

  const restaurantId = ctx.restaurantId;
  const isTakeaway = body.orderType === 'takeaway';
  const requestedTable = isTakeaway ? null : toPositiveInt(body.tableNumber, { min: 1, max: 9999 });
  // A table merged into another one orders on the main table's order; its dishes are tagged
  // with the table they are for, so the kitchen knows where to serve them.
  let tableNum = requestedTable;
  let forTable: number | null = null;
  if (requestedTable) {
    const resolved = await resolveOrderTable(restaurantId, requestedTable);
    tableNum = resolved.mainTable;
    forTable = resolved.forTable ?? await checkForTable(restaurantId, tableNum, body.forTable);
  }

  let table: any = null;
  if (!isTakeaway) {
    if (!tableNum) throw new ApiError(400, 'Table number is required for dine-in orders');
    table = must(await db().from('restaurant_tables').select('*').eq('restaurant_id', restaurantId).eq('table_number', tableNum).maybeSingle());
    if (!table) throw new ApiError(400, `Table ${tableLabel(tableNum)} does not exist`);
  }

  const items = await priceItems(body.items, restaurantId);
  const notes = String(body.notes || '').slice(0, 300);
  // Name / phone typed by staff (takeaway); there are no customer accounts
  const customerName = String(body.customerName || (isTakeaway ? 'Takeaway Customer' : `Table ${tableLabel(tableNum)} Guest`)).slice(0, 80);
  const customerPhone = String(body.customerPhone || '').slice(0, 20);
  const customerCount = toPositiveInt(body.customerCount, { min: 1, max: 100 }) || 1;

  // "Send to Kitchen" carries a request key: a double tap or a retry after a lost answer
  // returns the same order instead of adding the dishes again (peak-hour test PEAK-01/02).
  const requestKey = typeof body.requestKey === 'string' && /^[A-Za-z0-9-]{8,80}$/.test(body.requestKey) ? body.requestKey : null;
  const p = {
    restaurant_id: restaurantId,
    is_takeaway: isTakeaway,
    table_id: table?.id || null,
    table_number: tableNum,
    customer_id: null,
    customer_code: '',
    customer_name: customerName,
    customer_phone: customerPhone,
    customer_count: customerCount,
    notes,
    takeaway_token: isTakeaway ? String(body.takeawayToken || '').slice(0, 20) : '',
    waiter_id: ctx.user.id,
    waiter_name: ctx.user.name,
    needs_approval: false,
    items,
    ...(requestKey ? { request_key: requestKey } : {}),
  };
  const place = async (): Promise<{ order_id: string; created: boolean; duplicate?: boolean }> => {
    try {
      return await rpc('place_order_once', { p });
    } catch (err) {
      // database not updated yet (migration 20261123000017): place it the old way
      if (!(err instanceof Error && /place_order_once|PGRST202|Could not find the function/i.test(err.message))) throw err;
      return await rpc('place_order', { p });
    }
  };
  // The table belongs to the captain whose order opens it
  const result = table ? await openingTable(ctx, table.id, place) : await place();
  if (result.duplicate) {
    return json((await getOrder(result.order_id, restaurantId))!, 200);
  }

  let order = (await getOrder(result.order_id, restaurantId))!;
  if (forTable) {
    await restoreItemTables(order._id, [], { batch: result.created ? 1 : order.batchCount || 1, forTable });
    order = (await getOrder(result.order_id, restaurantId))!;
  }

  if (!result.created) {
    if (await clearBillRequest(order._id)) order = (await getOrder(result.order_id, restaurantId))!;
    // More dishes for a running order (even one already served): it goes back to the kitchen as a
    // New ticket, so the chef taps Start Cooking for the added dishes like for any new order.
    if (order.status !== 'pending') {
      await rpc('update_order_status', { p_order_id: order._id, p_restaurant_id: restaurantId, p_status: 'pending' });
      order = (await getOrder(result.order_id, restaurantId))!;
    }
    await broadcast([...orderMessages('order-updated', order), staffMessage(restaurantId, 'table-updated')]);
    return json(order, 200);
  }

  await broadcast([
    ...orderMessages('new-order', order),
    ...orderMessages('order-created', order),
    ...(table ? [staffMessage(restaurantId, 'table-updated')] : []),
  ]);
  return json(order, 201);
}, 400);
