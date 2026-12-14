import { readFileSync, existsSync } from 'node:fs';
import { request, type APIRequestContext } from '@playwright/test';

// Shared helpers for the QA suite.
export const ROLES = ['admin', 'manager', 'waiter', 'kitchen'] as const;
export type Role = typeof ROLES[number];
export const BASE = process.env.QA_BASE_URL || 'http://localhost:3000';
export const authFile = (role: Role) => `e2e/.auth/${role}.json`;
export const QA_TAG = 'QA-TEST';
// The only tables the suite orders on (16.1 – 16.4)
export const QA_TABLES = [1601, 1602, 1603, 1604];

function env() {
  if (!existsSync('.env.qa.local')) throw new Error('Run: node scripts/qa-accounts.mjs');
  const out: Record<string, string> = {};
  for (const line of readFileSync('.env.qa.local', 'utf8').split('\n')) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m) out[m[1]] = m[2];
  }
  return out;
}

export function credentials(role: Role) {
  const e = env();
  const k = `QA_${role.toUpperCase()}`;
  return { email: e[`${k}_EMAIL`], password: e[`${k}_PASSWORD`] };
}

/** An API client signed in as a QA role (cookies from the setup step). */
export async function api(role: Role | null): Promise<APIRequestContext> {
  return request.newContext({ baseURL: BASE, ...(role ? { storageState: authFile(role) } : {}) });
}

export async function menuItem(ctx: APIRequestContext, name: string, quantity = 1, notes = '') {
  const menu = await (await ctx.get('/api/menu?available=true')).json();
  const m = menu.find((x: { name: string }) => x.name === name);
  if (!m) throw new Error(`Dish not on menu: ${name}`);
  return { menuItemId: m._id, name: m.name, price: Number(m.price), quantity, notes };
}

/** Make sure a QA table is free before a scenario (cancels any QA order left on it). */
export async function freeTable(admin: APIRequestContext, tableNumber: number) {
  const tables = await (await admin.get('/api/tables')).json();
  for (const t of tables.filter((x: { tableNumber: number; mergedInto: number | null }) => x.mergedInto === tableNumber || x.tableNumber === tableNumber)) {
    if (t.mergedInto) await admin.post('/api/tables/merge', { data: { unmerge: t.tableNumber } });
  }
  const orders = await (await admin.get('/api/orders?active=true')).json();
  const open = orders.find((o: { tableNumber: number }) => o.tableNumber === tableNumber);
  if (open) {
    if (!/^QA /.test(open.waiterName || '') && !String(open.notes || '').includes(QA_TAG)) {
      throw new Error(`Table ${tableNumber} has a REAL order #${open.orderNumber}; not touching it`);
    }
    await admin.post(`/api/orders/${open._id}/cancel`, { data: { wholeOrder: true, reason: QA_TAG } });
  }
  const t = (await (await admin.get('/api/tables')).json()).find((x: { tableNumber: number }) => x.tableNumber === tableNumber);
  if (t && t.status !== 'available' && !t.currentOrderId) await admin.put(`/api/tables/${t._id}`, { data: { status: 'available' } });
}

export const money = (n: number) => Math.round(n * 100) / 100;

// ─── Kitchen Mode for the KOT tests ─────────────────────────────────────────
// KOT slips are only made in Thermal Printer / Both mode, and that needs a printer IP. The tests
// use 192.0.2.1 (an address reserved for documentation that never reaches a real device) and
// only while the print program has never connected / is off, so nothing can print. The
// restaurant's own settings are put back exactly afterwards (directly, so no real KOT is cleared).
import { createClient } from '@supabase/supabase-js';
import { config as loadEnv } from 'dotenv';

const TEST_PRINTER_IP = '192.0.2.1';
type PrinterRow = { id: string; kitchen_mode: string; printer_ip: string; print_agent_seen_at: string | null };

function serviceDb() {
  loadEnv({ path: '.env.local', quiet: true } as never);
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
}

/** Turn KOT printing on for the tests (fake printer). Returns the settings to restore. */
export async function startTestPrinting(mode: 'both' | 'printer' = 'both'): Promise<PrinterRow> {
  const db = serviceDb();
  const { data: r, error } = await db.from('restaurants').select('id, kitchen_mode, printer_ip, print_agent_seen_at').eq('active', true).single();
  if (error) throw new Error(error.message);
  const row = r as PrinterRow;
  if (row.print_agent_seen_at && Date.now() - new Date(row.print_agent_seen_at).getTime() < 10 * 60_000) {
    throw new Error('The print program is running: test KOTs could print. Aborting.');
  }
  if (row.printer_ip && row.printer_ip !== TEST_PRINTER_IP) {
    throw new Error('A real printer IP is set: test KOTs could print. Aborting.');
  }
  const up = await db.from('restaurants').update({ kitchen_mode: mode, printer_ip: TEST_PRINTER_IP }).eq('id', row.id);
  if (up.error) throw new Error(up.error.message);
  return row;
}

/** Put the restaurant's Kitchen Mode / printer IP back as they were. */
export async function stopTestPrinting(saved: PrinterRow | undefined) {
  if (!saved) return;
  const { error } = await serviceDb().from('restaurants').update({ kitchen_mode: saved.kitchen_mode, printer_ip: saved.printer_ip }).eq('id', saved.id);
  if (error) throw new Error(error.message);
}
