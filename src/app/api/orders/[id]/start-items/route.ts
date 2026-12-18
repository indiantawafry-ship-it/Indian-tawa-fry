import { requireStaff } from '@/server/auth';
import { db, rpc } from '@/server/db';
import { getOrder } from '@/server/data';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { broadcast, orderMessages } from '@/server/realtime';

// Kitchen: start cooking dishes. They move from the New tab to Cooking.
//   POST { itemIds: [...] }   one or some dishes
//   POST {}                   every dish not started yet (the ticket's Start Cooking button)
// The order stays "pending" (New) while any dish is still waiting, and becomes "preparing"
// once every dish has been started.
export const POST = route(async (req, { id }) => {
  const ctx = await requireStaff();
  // Only the kitchen login cooks; admin / manager see the Kitchen View but don't change it
  if (ctx.user.role !== 'kitchen') throw new ApiError(403, 'Only the kitchen can start cooking');
  if (!isUuid(id)) throw new ApiError(404, 'Order not found or already closed');
  const body = await readBody(req);
  const itemIds = Array.isArray(body.itemIds) ? body.itemIds.filter((x: unknown) => typeof x === 'string' && isUuid(x)).slice(0, 100) : [];

  const order = await getOrder(id, ctx.restaurantId);
  if (!order || ['completed', 'cancelled'].includes(order.status)) throw new ApiError(404, 'Order not found or already closed');

  let q = db().from('order_items').update({ started: true, started_at: new Date().toISOString() })
    .eq('order_id', id).eq('served', false).eq('started', false);
  if (itemIds.length) q = q.in('id', itemIds);
  const { error } = await q;
  if (error) {
    if (!/started/.test(error.message)) throw new ApiError(400, error.message);
    // The "dish started" SQL isn't run yet: starting the whole ticket still works the old way
    if (itemIds.length) throw new ApiError(400, 'Starting one dish needs the "dish started" SQL in Supabase. Use Start Cooking for now.');
    if (['pending', 'accepted'].includes(order.status)) {
      await rpc('update_order_status', { p_order_id: id, p_restaurant_id: ctx.restaurantId, p_status: 'preparing' });
    }
    const updated = (await getOrder(id, ctx.restaurantId))!;
    await broadcast(orderMessages('order-status-updated', updated));
    return json(updated);
  }

  const { count: waiting } = await db().from('order_items').select('id', { count: 'exact', head: true })
    .eq('order_id', id).eq('served', false).eq('started', false);
  if ((waiting ?? 0) === 0 && ['pending', 'accepted'].includes(order.status)) {
    await rpc('update_order_status', { p_order_id: id, p_restaurant_id: ctx.restaurantId, p_status: 'preparing' });
  }

  const updated = (await getOrder(id, ctx.restaurantId))!;
  await broadcast(orderMessages('order-status-updated', updated));
  return json(updated);
}, 400);
