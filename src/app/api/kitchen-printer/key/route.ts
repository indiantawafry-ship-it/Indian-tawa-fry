import { requireAdmin } from '@/server/auth';
import { db } from '@/server/db';
import { ApiError, json, route } from '@/server/http';
import { hashKey, newPrintKey } from '@/server/kot';

// Admin: create a new print key for the print program. It is shown ONCE; only a scrambled
// copy (hash) is stored. A new key stops the old one from working.
export const POST = route(async () => {
  const ctx = await requireAdmin();
  const key = newPrintKey();
  const { error } = await db().from('restaurants').update({ print_agent_key_hash: hashKey(key) }).eq('id', ctx.restaurantId);
  if (error) throw new ApiError(400, error.message);
  return json({ key });
});
