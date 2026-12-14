import { requireAdmin } from '@/server/auth';
import { db } from '@/server/db';
import { ApiError, isUuid, json, route } from '@/server/http';

// Admin: remove a discount date (bills already made keep their discount).
export const DELETE = route(async (_req, { id }) => {
  const ctx = await requireAdmin();
  if (!isUuid(id)) throw new ApiError(404, 'Discount not found');
  const { data } = await db().from('discount_days').delete().eq('id', id).eq('restaurant_id', ctx.restaurantId).select('id');
  if (!data?.length) throw new ApiError(404, 'Discount not found');
  return json({ message: 'Discount removed' });
});
