import { requireStaffNotKitchen } from '@/server/auth';
import { db, must, rpc } from '@/server/db';
import { getOrder } from '@/server/data';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { broadcast, orderMessages, staffMessage } from '@/server/realtime';
import { assertCanOpen } from '@/server/order-lock';

// Captain: mark single dishes as served (the ones the kitchen made ready), so food goes out
// as it comes. When every dish of the order is served, the order itself becomes Served.
//   POST { itemIds: [...] }
export const POST = route(async (req, { id }) => {
  const ctx = await requireStaffNotKitchen();
  if (!isUuid(id)) throw new ApiError(404, 'Order not found or already closed');
  const body = await readBody(req);
  const itemIds = Array.isArray(body.itemIds) ? body.itemIds.filter((x: unknown) => typeof x === 'string' && isUuid(x)).slice(0, 100) : [];
  if (!itemIds.length) throw new ApiError(400, 'Choose the dish to serve');

  const order = await getOrder(id, ctx.restaurantId);
  if (!order || ['completed', 'cancelled'].includes(order.status)) throw new ApiError(404, 'Order not found or already closed');
  assertCanOpen(ctx, order);

  const changed = must(await db().from('order_items')
    .update({ served: true, served_at: new Date().toISOString() })
    .eq('order_id', id).in('id', itemIds).eq('served', false)
    .select('name, quantity, table_number')) as { name: string; quantity: number; table_number: number | null }[];

  const { count: left } = await db().from('order_items').select('id', { count: 'exact', head: true }).eq('order_id', id).eq('served', false);
  const allServed = (left ?? 0) === 0 && order.status !== 'served';
  if (allServed) {
    await rpc('update_order_status', { p_order_id: id, p_restaurant_id: ctx.restaurantId, p_status: 'served' });
  }

  const updated = (await getOrder(id, ctx.restaurantId))!;
  await broadcast([
    staffMessage(ctx.restaurantId, 'items-served', {
      order: updated,
      items: changed.map(c => ({ name: c.name, quantity: c.quantity, tableNumber: c.table_number })),
    }),
    ...(allServed ? orderMessages('order-status-updated', updated) : []),
  ]);
  return json(updated);
}, 400);
