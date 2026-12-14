import { requireStaff } from '@/server/auth';
import { db } from '@/server/db';
import { json, route } from '@/server/http';
import { kitchenMode } from '@/server/kot';

// Any staff: how the kitchen gets its orders (Settings -> Kitchen Mode). The Kitchen screen
// uses it to say when KOTs are printing on the kitchen printer instead.
export const GET = route(async () => {
  const ctx = await requireStaff();
  const { data: r } = await db().from('restaurants').select('*').eq('id', ctx.restaurantId).single();
  return json({ mode: kitchenMode(r) });
});
