import { isManagerRole, requireStaffNotKitchen } from '@/server/auth';
import { CANCEL_REASONS, cancellationMessages, recordCancellations } from '@/server/cancellations';
import { db, must, rpc } from '@/server/db';
import { getOrder, getOrderRow } from '@/server/data';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { orderDoc } from '@/server/mappers';
import { cancelOrderItems, restoreItemTables } from '@/server/orders';
import { broadcast, orderMessages, staffMessage } from '@/server/realtime';
import { assertCanOpen } from '@/server/order-lock';

// Captain, manager or admin: cancel dishes the guest no longer wants, or the whole order.
//   body: { items: [{ name, quantity }], reason }  or  { wholeOrder: true, reason }
// Cancelled dishes are removed from the order (so never billed) and recorded with the reason
// and who did it. A dish already served can be cancelled by the admin / manager only.
export const POST = route(async (req, { id }) => {
  const ctx = await requireStaffNotKitchen();
  const body = await readBody(req);
  if (!isUuid(id)) throw new ApiError(404, 'Order not found');

  const reason = String(body.reason || '').trim().slice(0, 120);
  if (!reason) throw new ApiError(400, `Choose a reason: ${CANCEL_REASONS.join(', ')}`);

  const row = await getOrderRow(id, ctx.restaurantId);
  if (!row || ['completed', 'cancelled'].includes(row.status)) throw new ApiError(404, 'Order not found or already closed');
  const order = orderDoc(row);
  assertCanOpen(ctx, order);

  const wholeOrder = body.wholeOrder === true;
  const requested = wholeOrder
    ? order.items.map(i => ({ name: i.name, quantity: i.quantity }))
    : (Array.isArray(body.items) ? body.items : []);
  const { items, removed } = cancelOrderItems(order, requested, { allowServed: isManagerRole(ctx.user.role) });

  if (items.length === 0) {
    // Nothing left: the order itself is cancelled and the table is freed
    try {
      await rpc('update_order_status', { p_order_id: order._id, p_restaurant_id: ctx.restaurantId, p_status: 'cancelled' });
    } catch (err) {
      if (err instanceof Error && err.message.includes('ORDER_NOT_FOUND')) throw new ApiError(404, 'Order not found or already closed');
      throw err;
    }
  } else {
    try {
      await rpc('edit_order', { p: { order_id: order._id, restaurant_id: ctx.restaurantId, expected_version: row.version, items, last_updated_by_waiter: new Date().toISOString() } });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('ORDER_NOT_FOUND')) throw new ApiError(404, 'Order not found or already closed');
      if (msg.includes('ORDER_CHANGED')) throw new ApiError(409, 'This order was just changed by someone else. Please reopen it and try again.');
      throw err;
    }
  }

  if (items.length) await restoreItemTables(order._id, order.items);
  const closed = items.length === 0;
  await recordCancellations(ctx, order, removed, reason, closed);
  const updated = (await getOrder(order._id, ctx.restaurantId))!;
  await broadcast([
    ...orderMessages(closed ? 'order-status-updated' : 'order-updated', updated),
    ...cancellationMessages(updated, removed, closed, ctx.user.name),
    ...(closed && updated.tableId ? [staffMessage(ctx.restaurantId, 'table-updated')] : []),
  ]);
  return json(updated);
}, 400);

// Staff: the cancellations of one order (for the order details)
export const GET = route(async (_req, { id }) => {
  const ctx = await requireStaffNotKitchen();
  if (!isUuid(id)) throw new ApiError(404, 'Order not found');
  const order = await getOrder(id, ctx.restaurantId);
  if (order) assertCanOpen(ctx, order);
  const rows = must(await db().from('order_cancellations')
    .select('item_name, quantity, price, was_served, whole_order, reason, cancelled_by_name, created_at')
    .eq('restaurant_id', ctx.restaurantId).eq('order_id', id).order('created_at'));
  return json(rows.map((r: any) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
    name: r.item_name, quantity: r.quantity, price: Number(r.price), wasServed: r.was_served,
    wholeOrder: r.whole_order, reason: r.reason, by: r.cancelled_by_name, at: r.created_at,
  })));
});
