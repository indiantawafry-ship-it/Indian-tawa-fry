import type { NextRequest } from 'next/server';
import { db } from '@/server/db';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { agentRestaurant } from '@/server/kot';
import { broadcast, staffMessage } from '@/server/realtime';

// The print program reports back on one KOT:
//   { result: 'printed' }               -> done
//   { result: 'failed', error: '...' }  -> back in the queue, tried again (e.g. printer off)
//   { result: 'release' }               -> not tried (an earlier KOT failed), back in the queue
export const POST = route(async (req: NextRequest, { id }) => {
  const r = await agentRestaurant(req);
  if (!isUuid(id)) throw new ApiError(404, 'KOT not found');
  const body = await readBody(req);
  const { data: job } = await db().from('kot_jobs').select('id, attempts, order_id').eq('id', id).eq('restaurant_id', r.id).maybeSingle();
  if (!job) throw new ApiError(404, 'KOT not found');

  let update: Record<string, unknown>;
  if (body.result === 'printed') {
    update = { status: 'printed', printed_at: new Date().toISOString(), last_error: '', attempts: (job.attempts || 0) + 1 };
  } else if (body.result === 'failed') {
    update = { status: 'waiting', attempts: (job.attempts || 0) + 1, last_error: String(body.error || 'Printer did not answer').slice(0, 200) };
  } else if (body.result === 'release') {
    update = { status: 'waiting' };
  } else {
    throw new ApiError(400, 'result must be printed, failed or release');
  }
  const { error } = await db().from('kot_jobs').update(update).eq('id', job.id);
  if (error) throw new ApiError(400, error.message);
  if (body.result !== 'release') {
    await broadcast([staffMessage(r.id, 'kot-updated', { orderId: job.order_id, result: body.result })]);
  }
  return json({ ok: true });
}, 400);
