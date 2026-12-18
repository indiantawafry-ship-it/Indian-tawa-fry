import { requireStaff } from '@/server/auth';
import { rpc } from '@/server/db';
import { getOrder } from '@/server/data';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { broadcast, orderMessages, staffMessage } from '@/server/realtime';

// Kitchen display: tick (or untick) single dishes as Ready.
//   POST { itemIds: [...], ready: true | false }
// When every dish that is not served yet is ready, the order itself becomes Ready; unticking one
// puts it back to Preparing. The captains get a "dish ready" alert.
export const POST = route(async (req, { id }) => {
  const ctx = await requireStaff();
  if (!['kitchen', 'admin', 'manager'].includes(ctx.user.role)) throw new ApiError(403, 'Only the kitchen can mark dishes ready');
  if (!isUuid(id)) throw new ApiError(404, 'Order not found or already closed');
  const body = await readBody(req);
  const itemIds = Array.isArray(body.itemIds) ? body.itemIds.filter((x: unknown) => typeof x === 'string' && isUuid(x)).slice(0, 100) : [];
  if (!itemIds.length) throw new ApiError(400, 'Choose the dish to mark ready');
  const ready = body.ready !== false;

  let result: { status: string; status_changed: boolean; ready: number; total: number; changed: { name: string; quantity: number; tableNumber: number | null }[] };
  try {
    result = await rpc('mark_items_ready', { p_order_id: id, p_restaurant_id: ctx.restaurantId, p_item_ids: itemIds, p_ready: ready });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('ORDER_NOT_FOUND')) throw new ApiError(404, 'Order not found or already closed');
    if (/mark_items_ready|PGRST202|Could not find the function/i.test(msg)) throw new ApiError(400, 'Run the dish-ready SQL in Supabase first.');
    throw err;
  }

  const order = (await getOrder(id, ctx.restaurantId))!;
  await broadcast([
    // Everyone's copy of the order (kitchen, captain, admin) gets the ticks
    staffMessage(ctx.restaurantId, 'items-ready', { order, ready, items: result.changed }),
    ...(result.status_changed ? orderMessages('order-status-updated', order) : []),
  ]);
  return json(order);
}, 400);
