import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { db } from './db';
import { env } from './env';
import { ApiError } from './http';
import { joinedTablesByMain } from './orders';
import { kotItems, kotPayload, type KotKind } from '@/lib/kot';
import type { OrderDoc } from './mappers';
/* eslint-disable @typescript-eslint/no-explicit-any */

// Kitchen KOT printing. The POS saves a KOT job; the print program on the manager PC
// (print-agent/) fetches it with its print key and prints it on the kitchen printer.

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');
export const newPrintKey = () => `dkp_${randomBytes(24).toString('base64url')}`;

/**
 * Saves a KOT for the kitchen. Never throws: the order itself already went through, and the
 * Kitchen screen shows it anyway. Nothing is saved in Kitchen Tablet mode, or before the print
 * program has been set up (a print key exists), so KOTs don't pile up without a printer.
 */
export async function queueKot(
  restaurantId: string,
  order: OrderDoc,
  opts: { kind: KotKind; batch?: number; removed?: { name: string; quantity: number }[]; wholeOrder?: boolean; by?: string },
) {
  try {
    const { data: r } = await db().from('restaurants').select('*').eq('id', restaurantId).maybeSingle();
    if (!r?.print_agent_key_hash || !printsKot(r)) return null;
    if (opts.kind === 'cancelled' && r.kot_print_cancelled === false) return null;

    const items = kotItems(order, opts);
    if (!items.length) return null;
    const joined = order.tableNumber ? (await joinedTablesByMain(restaurantId)).get(order.tableNumber) || [] : [];
    const payload = kotPayload(order, { kind: opts.kind, items, joinedTables: joined, timeZone: env.timeZone, wholeOrder: opts.wholeOrder, by: opts.by });

    const { data, error } = await db().from('kot_jobs')
      .insert({ restaurant_id: restaurantId, order_id: order._id, order_number: order.orderNumber, kind: opts.kind, payload })
      .select('id').single();
    if (error) throw new Error(error.message);
    return data.id as string;
  } catch (err) {
    console.error('Could not save the KOT:', err instanceof Error ? err.message : err);
    return null;
  }
}

export function kotJobDoc(j: any) {
  return {
    _id: j.id,
    orderId: j.order_id,
    orderNumber: j.order_number,
    kind: j.kind,
    status: j.status,
    attempts: j.attempts,
    lastError: j.last_error || '',
    createdAt: j.created_at,
    printedAt: j.printed_at,
    payload: j.payload,
  };
}

// For the Orders screen: the KOT state of each order ("printed", "waiting" or none)
export async function kotStateByOrder(restaurantId: string, orderIds: string[]) {
  const map = new Map<string, { status: string; printedAt: string | null; lastError: string; waiting: number }>();
  if (!orderIds.length) return map;
  const { data } = await db().from('kot_jobs').select('order_id, status, printed_at, last_error, created_at')
    .eq('restaurant_id', restaurantId).in('order_id', orderIds).order('created_at');
  (data || []).forEach((j: any) => {
    const cur = map.get(j.order_id) || { status: 'printed', printedAt: null, lastError: '', waiting: 0 };
    if (j.status !== 'printed') { cur.waiting += 1; cur.status = 'waiting'; cur.lastError = j.last_error || cur.lastError; }
    else cur.printedAt = j.printed_at;
    map.set(j.order_id, cur);
  });
  return map;
}

// ─── The print program's login (print key) ──────────────────────────────────

export class PrintAgentError extends Error {
  status = 401;
  constructor() { super('Print key not valid. Create a new one in POS -> Settings -> Kitchen -> Set up the kitchen printer.'); }
}

/** The restaurant whose print key is in `Authorization: Bearer <key>`. */
export async function requirePrintAgent(authHeader: string | null) {
  const key = (authHeader || '').replace(/^Bearer\s+/i, '').trim();
  if (!key.startsWith('dkp_') || key.length < 20) throw new PrintAgentError();
  const { data: r } = await db().from('restaurants').select('*').eq('print_agent_key_hash', hashKey(key)).maybeSingle();
  if (!r || !r.active) throw new PrintAgentError();
  return r as any;
}

/** requirePrintAgent for route handlers: a wrong key becomes a 401 response. */
export async function agentRestaurant(req: { headers: Headers }) {
  try {
    return await requirePrintAgent(req.headers.get('authorization'));
  } catch (err) {
    if (err instanceof PrintAgentError) throw new ApiError(401, err.message);
    throw err;
  }
}

// Settings -> Kitchen Mode: 'tablet' (Kitchen screen only), 'printer' (KOT slips only) or 'both'.
export type KitchenMode = 'tablet' | 'printer' | 'both';
export const KITCHEN_MODES: KitchenMode[] = ['tablet', 'printer', 'both'];
export function kitchenMode(r: any): KitchenMode {
  if (KITCHEN_MODES.includes(r?.kitchen_mode)) return r.kitchen_mode;
  // Before the Kitchen Mode SQL is run: print as before (whenever a print key exists)
  return r?.print_agent_key_hash ? 'both' : 'tablet';
}
export const printsKot = (r: any) => kitchenMode(r) !== 'tablet';

export function printerSettings(r: any) {
  return {
    mode: kitchenMode(r),
    ip: r?.printer_ip || '',
    port: Number(r?.printer_port) || 9100,
    width: Number(r?.printer_width) === 58 ? 58 : 80,
    copies: Math.min(5, Math.max(1, Number(r?.kot_copies) || 1)),
    printCancelled: r?.kot_print_cancelled !== false,
  };
}
