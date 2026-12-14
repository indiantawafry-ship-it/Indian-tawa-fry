import { test, expect, type APIRequestContext } from '@playwright/test';
import { api, freeTable, menuItem, QA_TAG } from '../qa';

// Kitchen display: each dish is marked Ready on its own, on QA table 16.3 only.
let admin: APIRequestContext, waiter: APIRequestContext, kitchen: APIRequestContext;
const TABLE = 1603;

test.beforeAll(async () => {
  [admin, waiter, kitchen] = await Promise.all([api('admin'), api('waiter'), api('kitchen')]);
  await freeTable(admin, TABLE);
});

test.afterAll(async () => {
  await freeTable(admin, TABLE).catch(() => {});
  await Promise.all([admin, waiter, kitchen].map(c => c.dispose()));
});

type Item = { _id: string; name: string; ready: boolean; served: boolean };
const byName = (o: { items: Item[] }, name: string) => o.items.find(i => i.name === name)!;
const tick = (ctx: APIRequestContext, orderId: string, ids: string[], ready = true) =>
  ctx.post(`/api/orders/${orderId}/items-ready`, { data: { itemIds: ids, ready } });

test('D1 one dish ready at a time; the order is Ready only when every dish is', async () => {
  const naan = await menuItem(waiter, 'Butter Naan', 2);
  const rice = await menuItem(waiter, 'Jeera Rice', 1);
  let res = await waiter.post('/api/orders', { data: { tableNumber: TABLE, customerCount: 2, notes: QA_TAG, items: [naan, rice] } });
  expect(res.status(), await res.text()).toBe(201);
  let order = await res.json();
  const naanId = byName(order, 'Butter Naan')._id;
  const riceId = byName(order, 'Jeera Rice')._id;
  expect(byName(order, 'Butter Naan').ready).toBe(false);

  // Only the kitchen (or admin / manager) ticks dishes
  expect((await tick(waiter, order._id, [naanId])).status()).toBe(403);
  expect((await tick(kitchen, order._id, [])).status()).toBe(400);

  // Naan ready, rice not: the order is Preparing, not Ready
  res = await tick(kitchen, order._id, [naanId]);
  expect(res.status(), await res.text()).toBe(200);
  order = await res.json();
  expect(byName(order, 'Butter Naan').ready).toBe(true);
  expect(byName(order, 'Jeera Rice').ready).toBe(false);
  expect(order.status).toBe('preparing');

  // Tapped by mistake: undo
  order = await (await tick(kitchen, order._id, [naanId], false)).json();
  expect(byName(order, 'Butter Naan').ready).toBe(false);

  // Both ready: the whole order becomes Ready by itself
  await tick(kitchen, order._id, [naanId]);
  order = await (await tick(kitchen, order._id, [riceId])).json();
  expect(order.status).toBe('ready');
  // the captain sees the ticks on their copy of the order
  const seen = await (await waiter.get(`/api/orders/${order._id}`)).json();
  expect(seen.items.every((i: Item) => i.ready)).toBe(true);

  // Unticking one puts the order back to Preparing
  order = await (await tick(kitchen, order._id, [riceId], false)).json();
  expect(order.status).toBe('preparing');
  order = await (await tick(kitchen, order._id, [riceId])).json();
  expect(order.status).toBe('ready');
});

test('D2 new dishes come in not ready; ticks stay; Mark All Ready ticks everything', async () => {
  const orders = await (await admin.get('/api/orders?active=true')).json();
  const order = orders.find((o: { tableNumber: number }) => o.tableNumber === TABLE);
  expect(order.status).toBe('ready');

  // The captain adds a dish: the order goes back to Preparing, the old ticks stay
  const naan = await menuItem(waiter, 'Butter Naan', 2);
  const rice = await menuItem(waiter, 'Jeera Rice', 1);
  let res = await waiter.put(`/api/orders/${order._id}`, { data: { items: [{ ...naan, quantity: 3 }, rice] } });
  expect(res.status(), await res.text()).toBe(200);
  let updated = await res.json();
  expect(updated.status).toBe('preparing');
  const naans = updated.items.filter((i: Item) => i.name === 'Butter Naan');
  expect(naans.map((i: Item) => i.ready).sort()).toEqual([false, true]); // old batch ticked, new one not
  expect(byName(updated, 'Jeera Rice').ready).toBe(true);

  // The manager cancels the only dish that was not ready: the order is Ready by itself
  res = await admin.post(`/api/orders/${order._id}/cancel`, { data: { items: [{ name: 'Butter Naan', quantity: 1 }], reason: QA_TAG } });
  expect(res.status(), await res.text()).toBe(200);
  updated = await (await admin.get(`/api/orders/${order._id}`)).json();
  expect(updated.items.every((i: Item) => i.ready)).toBe(true);
  expect(updated.status).toBe('ready');

  // Captain adds another dish, then the kitchen uses Mark All Ready: every dish ticked
  res = await waiter.put(`/api/orders/${order._id}`, { data: { items: [naan, { ...rice, quantity: 2 }] } });
  expect(res.status(), await res.text()).toBe(200);
  expect((await res.json()).status).toBe('preparing');
  res = await kitchen.put(`/api/orders/${order._id}/status`, { data: { status: 'ready' } });
  expect(res.status(), await res.text()).toBe(200);
  updated = await res.json();
  expect(updated.status).toBe('ready');
  expect(updated.items.every((i: Item) => i.ready)).toBe(true);

  // The captain serves it
  res = await waiter.put(`/api/orders/${order._id}/status`, { data: { status: 'served' } });
  expect(res.status(), await res.text()).toBe(200);
  expect((await res.json()).status).toBe('served');
});
