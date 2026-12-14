import { requireManager, requireStaffNotKitchen } from '@/server/auth';
import { db } from '@/server/db';
import { getOrder } from '@/server/data';
import { ApiError, isUuid, json, route } from '@/server/http';
import { kotJobDoc, queueKot } from '@/server/kot';

// The KOTs of one order (Orders screen), and Reprint KOT (admin / manager).
export const GET = route(async (_req, { id }) => {
  const ctx = await requireStaffNotKitchen();
  if (!isUuid(id)) throw new ApiError(404, 'Order not found');
  const { data } = await db().from('kot_jobs').select('*').eq('restaurant_id', ctx.restaurantId).eq('order_id', id).order('created_at');
  return json((data || []).map(kotJobDoc));
});

export const POST = route(async (_req, { id }) => {
  const ctx = await requireManager();
  const order = await getOrder(id, ctx.restaurantId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (!order.items.length) throw new ApiError(400, 'This order has no dishes to print');
  const jobId = await queueKot(ctx.restaurantId, order, { kind: 'reprint', by: ctx.user.name });
  if (!jobId) throw new ApiError(400, 'Nothing to print: Kitchen Mode is Kitchen Tablet, or the printer is not set up (Settings -> Kitchen).');
  return json({ message: 'KOT sent to the kitchen printer' }, 201);
}, 400);
