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
