import { test, expect, type APIRequestContext } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { config as loadEnv } from 'dotenv';
import { api, freeTable, menuItem, QA_TAG, startTestPrinting, stopTestPrinting } from '../qa';

// Settings -> Kitchen Mode: Kitchen Tablet / Thermal Printer / Both, on QA table 16.2 only.
// Printing goes to a fake printer (see startTestPrinting). KOTs that were already waiting before
// the test (real ones) are put back afterwards, because switching to Tablet clears waiting KOTs.

let admin: APIRequestContext, manager: APIRequestContext, waiter: APIRequestContext, kitchen: APIRequestContext;
let saved: Awaited<ReturnType<typeof startTestPrinting>> | undefined;
let realWaiting: Record<string, unknown>[] = [];
const TABLE = 1602;

loadEnv({ path: '.env.local', quiet: true } as never);
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

const kotsOf = async (orderId: string) => (await (await admin.get(`/api/orders/${orderId}/kot`)).json()) as { kind: string; status: string }[];
const modeAs = async (ctx: APIRequestContext) => (await (await ctx.get('/api/kitchen-mode')).json()).mode;
const setMode = (mode: string) => admin.put('/api/kitchen-printer', { data: { mode } });

test.beforeAll(async () => {
  [admin, manager, waiter, kitchen] = await Promise.all([api('admin'), api('manager'), api('waiter'), api('kitchen')]);
  // Fake printer on, then start the scenario from Kitchen Tablet
  saved = await startTestPrinting('both');
  const { data } = await db.from('kot_jobs').select('*').neq('status', 'printed');
  realWaiting = data || [];
  await freeTable(admin, TABLE);
});

test.afterAll(async () => {
  await freeTable(admin, TABLE).catch(() => {});
  await stopTestPrinting(saved);
  // KOTs that were waiting before the test (cleared by the Tablet switch): put them back
  for (const j of realWaiting) {
    const { data } = await db.from('kot_jobs').select('id').eq('id', j.id as string).maybeSingle();
    if (!data) await db.from('kot_jobs').insert(j);
  }
  await Promise.all([admin, manager, waiter, kitchen].map(c => c.dispose()));
});

test('K1 only the admin can change the Kitchen Mode; everyone can read it', async () => {
  for (const ctx of [manager, waiter, kitchen]) {
    expect((await ctx.put('/api/kitchen-printer', { data: { mode: 'tablet' } })).status()).toBe(403);
  }
  for (const ctx of [admin, manager, waiter, kitchen]) expect(await modeAs(ctx)).toBe('both');
  expect((await setMode('fax')).status()).toBe(400);
});

test('K2 tablet -> printer -> both: KOT slips only when printing is on', async () => {
  // Kitchen Tablet: no KOT slip, the order is on the Kitchen screen
  let res = await setMode('tablet');
  expect(res.status(), await res.text()).toBe(200);
  expect((await res.json()).mode).toBe('tablet');
  expect(await modeAs(kitchen)).toBe('tablet');
  const naan = await menuItem(waiter, 'Butter Naan', 2);
  res = await waiter.post('/api/orders', { data: { tableNumber: TABLE, customerCount: 2, notes: QA_TAG, items: [naan] } });
  expect(res.status(), await res.text()).toBe(201);
  const order = await res.json();
  expect(await kotsOf(order._id)).toEqual([]);
  const onKitchen = await (await kitchen.get('/api/orders?active=true')).json();
  expect(onKitchen.some((o: { _id: string }) => o._id === order._id)).toBe(true);
  // the "KOT not printed" alert has nothing to report in Tablet mode
  expect((await (await manager.get('/api/kitchen-printer')).json()).waiting).toBe(0);

  // Thermal Printer: adding a dish prints an ADDITIONAL slip with just that dish
  res = await setMode('printer');
  expect(res.status(), await res.text()).toBe(200);
  expect(await modeAs(kitchen)).toBe('printer');
  const rice = await menuItem(waiter, 'Jeera Rice', 1);
  res = await waiter.put(`/api/orders/${order._id}`, { data: { items: [naan, rice] } });
  expect(res.status(), await res.text()).toBe(200);
  expect((await kotsOf(order._id)).map(k => k.kind)).toEqual(['additional']);
  // the Kitchen screen still shows the order in Printer mode
  const stillOnKitchen = await (await kitchen.get('/api/orders?active=true')).json();
  expect(stillOnKitchen.some((o: { _id: string }) => o._id === order._id)).toBe(true);

  // Back to Tablet: the waiting slip is cleared so it never prints later
  expect((await (await admin.get('/api/kitchen-printer')).json()).waiting).toBeGreaterThan(0);
  res = await setMode('tablet');
  expect(res.status()).toBe(200);
  expect((await res.json()).waiting).toBe(0);
  expect(await kotsOf(order._id)).toEqual([]);

  // Both: a new dish prints again
  res = await setMode('both');
  expect(res.status(), await res.text()).toBe(200);
  const dal = await menuItem(waiter, 'Dal Fry', 1).catch(() => menuItem(waiter, 'Butter Naan', 1));
  res = await waiter.put(`/api/orders/${order._id}`, { data: { items: [naan, rice, { ...dal, quantity: dal.name === 'Butter Naan' ? 3 : 1 }] } });
  expect(res.status(), await res.text()).toBe(200);
  expect((await kotsOf(order._id)).map(k => k.kind)).toEqual(['additional']);
});

test('K3 printing cannot be switched on without a printer IP', async () => {
  expect((await setMode('tablet')).status()).toBe(200);
  // no printer IP -> refused with a clear message, mode stays Tablet
  await db.from('restaurants').update({ printer_ip: '' }).eq('id', saved!.id);
  let res = await setMode('printer');
  expect(res.status()).toBe(400);
  expect((await res.json()).message).toMatch(/printer IP/i);
  expect(await modeAs(admin)).toBe('tablet');
  // while printing, the IP cannot be removed
  await db.from('restaurants').update({ printer_ip: '192.0.2.1' }).eq('id', saved!.id);
  expect((await setMode('both')).status()).toBe(200);
  res = await admin.put('/api/kitchen-printer', { data: { ip: '' } });
  expect(res.status()).toBe(400);
  expect((await res.json()).message).toMatch(/Kitchen Tablet/);
});
