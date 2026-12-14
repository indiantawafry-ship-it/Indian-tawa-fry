import { requireAdmin, requireManager } from '@/server/auth';
import { db } from '@/server/db';
import { ApiError, json, readBody, route } from '@/server/http';
import { KITCHEN_MODES, kitchenMode, printerSettings } from '@/server/kot';

// Settings -> Kitchen Mode / Kitchen Printer, and the KOT alert for admin / manager.
async function status(restaurantId: string) {
  const { data: r } = await db().from('restaurants').select('*').eq('id', restaurantId).single();
  const { data: waiting } = await db().from('kot_jobs').select('id, created_at, last_error')
    .eq('restaurant_id', restaurantId).neq('status', 'printed').order('created_at').limit(50);
  const list = waiting || [];
  return {
    ...printerSettings(r),
    keySet: Boolean(r?.print_agent_key_hash),
    agentSeenAt: r?.print_agent_seen_at || null,
    waiting: list.length,
    oldestWaitingAt: list[0]?.created_at || null,
    lastError: list.find(j => j.last_error)?.last_error || '',
    now: new Date().toISOString(),
  };
}

export const GET = route(async () => {
  const ctx = await requireManager();
  return json(await status(ctx.restaurantId));
});

// Admin: kitchen mode, printer IP / port / paper width / copies / KOT for cancelled dishes
export const PUT = route(async (req) => {
  const ctx = await requireAdmin();
  const body = await readBody(req);
  const update: Record<string, unknown> = {};
  if (body.ip !== undefined) {
    const ip = String(body.ip || '').trim();
    const ok = /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every(n => Number(n) <= 255);
    if (ip && !ok) throw new ApiError(400, 'Enter the printer IP like 192.168.1.50');
    update.printer_ip = ip;
  }
  if (body.port !== undefined) {
    const port = Number(body.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ApiError(400, 'Port must be a number (usually 9100)');
    update.printer_port = port;
  }
  if (body.width !== undefined) update.printer_width = Number(body.width) === 58 ? 58 : 80;
  if (body.copies !== undefined) {
    const copies = Number(body.copies);
    if (!Number.isInteger(copies) || copies < 1 || copies > 5) throw new ApiError(400, 'Copies must be 1 to 5');
    update.kot_copies = copies;
  }
  if (body.printCancelled !== undefined) update.kot_print_cancelled = Boolean(body.printCancelled);

  // Kitchen Mode: printing needs the print key and the printer IP first
  const { data: cur } = await db().from('restaurants').select('*').eq('id', ctx.restaurantId).single();
  if (body.mode !== undefined) {
    if (!KITCHEN_MODES.includes(body.mode)) throw new ApiError(400, 'Choose Kitchen Tablet, Thermal Printer or Both');
    if (cur && !('kitchen_mode' in cur)) throw new ApiError(400, 'Run the Kitchen Mode SQL in Supabase first.');
    update.kitchen_mode = body.mode;
  }
  const mode = (update.kitchen_mode as string) ?? kitchenMode(cur);
  const ip = (update.printer_ip as string) ?? cur?.printer_ip ?? '';
  if (mode !== 'tablet') {
    if (!cur?.print_agent_key_hash) throw new ApiError(400, 'To print KOTs, first create the print key below and start the print program on the manager PC.');
    if (!ip) throw new ApiError(400, body.ip !== undefined && body.mode === undefined
      ? 'KOTs are printing. Switch Kitchen Mode to Kitchen Tablet before removing the printer IP.'
      : 'To print KOTs, first enter and save the printer IP.');
  }

  if (Object.keys(update).length) {
    const { error } = await db().from('restaurants').update(update).eq('id', ctx.restaurantId);
    if (error) throw new ApiError(400, error.message);
  }
  // Switched to Kitchen Tablet: KOTs still waiting must not suddenly print later
  if (update.kitchen_mode === 'tablet') {
    await db().from('kot_jobs').delete().eq('restaurant_id', ctx.restaurantId).neq('status', 'printed');
  }
  return json(await status(ctx.restaurantId));
}, 400);
