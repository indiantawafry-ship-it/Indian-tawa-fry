import { requireManager } from '@/server/auth';
import { db } from '@/server/db';
import { json, route } from '@/server/http';
import { localDay } from '@/server/billing';

// Billing screen: the Bill No the next bill of today will get, shown on the bill preview
// before "Generate" (the real number is still given when the bill is generated).
export const GET = route(async () => {
  const ctx = await requireManager();
  const { data } = await db().from('counters').select('seq')
    .eq('key', `bill-day:${ctx.restaurantId}:${localDay()}`).maybeSingle();
  return json({ next: (Number(data?.seq) || 0) + 1 });
});
