import { requireAdmin } from '@/server/auth';
import { db } from '@/server/db';
import { ApiError, json, route } from '@/server/http';
import { env } from '@/server/env';
import { kotTime } from '@/lib/kot';

// Admin: Test Print. A short slip that goes through the same path as a real KOT.
export const POST = route(async () => {
  const ctx = await requireAdmin();
  const { data: r } = await db().from('restaurants').select('print_agent_key_hash, printer_ip').eq('id', ctx.restaurantId).single();
  if (!r?.print_agent_key_hash) throw new ApiError(400, 'Create the print key and start the print program first.');
  if (!r.printer_ip) throw new ApiError(400, 'Enter and save the printer IP first.');
  const payload = {
    kind: 'test', orderNumber: null, takeaway: false, tables: '', token: '', captain: ctx.user.name, by: ctx.user.name,
    guests: null, time: kotTime(new Date(), env.timeZone), notes: 'Kitchen printer is working!', wholeOrder: false,
    items: [{ name: 'Test Print', quantity: 1, notes: '', forTable: '' }],
  };
  const { error } = await db().from('kot_jobs').insert({ restaurant_id: ctx.restaurantId, kind: 'test', payload });
  if (error) throw new ApiError(400, error.message);
  return json({ message: 'Test KOT sent. It prints in a few seconds if the print program is running.' }, 201);
}, 400);
