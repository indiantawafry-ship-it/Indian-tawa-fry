import type { NextRequest } from 'next/server';
import { db } from '@/server/db';
import { json, route } from '@/server/http';
import { agentRestaurant, printerSettings } from '@/server/kot';
/* eslint-disable @typescript-eslint/no-explicit-any */

// The print program on the manager PC (print-agent/) calls this every ~2 seconds with its
// print key. It doubles as the "I'm alive" signal shown in Settings -> Kitchen.
// Returns the printer settings and the next KOTs to print, oldest first.
export const GET = route(async (req: NextRequest) => {
  const r = await agentRestaurant(req);
  await db().from('restaurants').update({ print_agent_seen_at: new Date().toISOString() }).eq('id', r.id);

  const printer = printerSettings(r);
  if (!printer.ip) return json({ printer, jobs: [], message: 'Set the printer IP in POS -> Settings -> Kitchen -> Set up the kitchen printer.' });

  const limit = Math.min(10, Math.max(1, Number(req.nextUrl.searchParams.get('limit')) || 5));
  const { data, error } = await db().rpc('claim_kot_jobs', { p_restaurant_id: r.id, p_limit: limit });
  if (error) throw new Error(error.message);
  const jobs = ((data || []) as any[])
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    .map(j => ({ id: j.id, kind: j.kind, payload: j.payload, createdAt: j.created_at, attempts: j.attempts }));
  return json({ printer, jobs });
});
