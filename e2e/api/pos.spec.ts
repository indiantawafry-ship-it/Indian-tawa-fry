import { test, expect, type APIRequestContext } from '@playwright/test';
import { api, freeTable, menuItem, money, QA_TAG, startTestPrinting, stopTestPrinting } from '../qa';

// Phase 3 / 9 — restaurant workflows through the real API, on QA tables 16.1–16.4 only.
// Every order carries the QA-TEST note; scripts/qa-cleanup.mjs removes all of it afterwards.

let admin: APIRequestContext, manager: APIRequestContext, waiter: APIRequestContext, kitchen: APIRequestContext;
let gstRate = 5;
let savedPrinter: Awaited<ReturnType<typeof startTestPrinting>> | undefined;

test.beforeAll(async () => {
  [admin, manager, waiter, kitchen] = await Promise.all([api('admin'), api('manager'), api('waiter'), api('kitchen')]);
  // KOT slips are checked here: printing on, to a fake printer (aborts if a real one is set up)
  savedPrinter = await startTestPrinting('both');
  gstRate = (await (await admin.get('/api/restaurant')).json()).gstRate ?? 5;
  for (const t of [1601, 1602, 1603, 1604]) await freeTable(admin, t);
});

test.afterAll(async () => {
  for (const t of [1601, 1602, 1603, 1604]) await freeTable(admin, t).catch(() => {});
  await stopTestPrinting(savedPrinter);
  await Promise.all([admin, manager, waiter, kitchen].map(c => c.dispose()));
});

const sum = (items: { price: number; quantity: number }[]) => items.reduce((n, i) => n + i.price * i.quantity, 0);
const kotsOf = async (orderId: string) => (await (await admin.get(`/api/orders/${orderId}/kot`)).json()) as { kind: string; payload: { items: { name: string; quantity: number; notes: string; forTable: string }[]; tables: string; notes: string } }[];
const tableOf = async (n: number) => (await (await admin.get('/api/tables')).json()).find((t: { tableNumber: number }) => t.tableNumber === n);

test('S1 dine-in: order -> KOT -> add items -> kitchen flow -> bill with 10% -> table freed', async () => {
  const biryani = await menuItem(waiter, 'Chicken Biryani', 2, 'extra raita');
  const naan = await menuItem(waiter, 'Butter Naan', 3);
  // Price tampering: the server must use the menu price, not the price the client sends
  const res = await waiter.post('/api/orders', { data: { tableNumber: 1601, customerCount: 3, notes: QA_TAG, items: [biryani, { ...naan, price: 1 }] } });
  expect(res.status(), await res.text()).toBe(201);
  const order = await res.json();
  expect(order.tableNumber).toBe(1601);
  expect(order.items.find((i: { name: string }) => i.name === 'Butter Naan').price).toBe(naan.price);
  expect(Number(order.totalAmount)).toBe(money(sum([biryani, naan])));
  expect((await tableOf(1601)).status).toBe('occupied');

  let kots = await kotsOf(order._id);
  expect(kots.map(k => k.kind)).toEqual(['new']);
  expect(kots[0].payload.tables).toBe('16.1');
  expect(kots[0].payload.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'Chicken Biryani', quantity: 2, notes: 'extra raita' }),
    expect.objectContaining({ name: 'Butter Naan', quantity: 3 }),
  ]));

  // Captain adds dishes -> ADDITIONAL KOT with only the new dish
  const rice = await menuItem(waiter, 'Jeera Rice', 1);
  const add = await waiter.put(`/api/orders/${order._id}`, { data: { items: [biryani, naan, rice] } });
  expect(add.status(), await add.text()).toBe(200);
  kots = await kotsOf(order._id);
  expect(kots.map(k => k.kind)).toEqual(['new', 'additional']);
  expect(kots[1].payload.items.map(i => `${i.quantity} ${i.name}`)).toEqual(['1 Jeera Rice']);

  // Captain may NOT take away a dish already sent to the kitchen
  const reduce = await waiter.put(`/api/orders/${order._id}`, { data: { items: [biryani, { ...naan, quantity: 1 }, rice] } });
  expect(reduce.status()).toBe(403);

  // Kitchen status flow
  for (const s of ['preparing', 'ready', 'served']) {
    const r = await kitchen.put(`/api/orders/${order._id}/status`, { data: { status: s } });
    expect(r.status(), `${s}: ${await r.text()}`).toBe(200);
  }
  expect((await kitchen.put(`/api/orders/${order._id}/status`, { data: { status: 'completed' } })).status()).toBe(400);

  // Waiters cannot bill
  expect((await waiter.post('/api/bills', { data: { orderId: order._id, paymentMode: 'cash' } })).status()).toBe(403);

  // Bill with 10% discount, checked to the rupee
  const sub = sum([biryani, naan, rice]);
  const bill = await manager.post('/api/bills', { data: { orderId: order._id, paymentMode: 'card', discount: { type: 'percent', value: 10, reason: QA_TAG } } });
  expect(bill.status(), await bill.text()).toBe(201);
  const b = await bill.json();
  const disc = Math.round(sub * 0.1);
  const gst = Math.round((sub - disc) * gstRate / 100);
  expect([b.subtotal, b.discountAmount, b.gstAmount, b.totalAmount]).toEqual([sub, disc, gst, sub - disc + gst]);
  expect(b.paymentMode).toBe('card');
  expect(b.discountType).toBe('percent');
  expect(b.items.reduce((n: number, i: { total: number }) => n + i.total, 0)).toBe(sub);

  // Can't bill twice, table is free, order completed
  expect((await manager.post('/api/bills', { data: { orderId: order._id, paymentMode: 'cash' } })).status()).toBe(409);
  expect((await tableOf(1601)).status).toBe('available');
  expect((await (await admin.get(`/api/orders/${order._id}`)).json()).status).toBe('completed');

  // Payment mode can be corrected afterwards (admin/manager)
  const pay = await manager.put(`/api/orders/${order._id}/payment`, { data: { paymentMode: 'upi' } });
  expect(pay.status(), await pay.text()).toBe(200);
  const bills = await (await manager.get('/api/bills')).json();
  expect(bills.find((x: { _id: string }) => x._id === b._id).paymentMode).toBe('upi');
});

test('S2 takeaway: parcel with name/phone, Rs 50 off, UPI bill', async () => {
  const soup = await menuItem(manager, 'Tomato Soup', 2);
  const res = await manager.post('/api/orders', { data: { orderType: 'takeaway', customerName: `${QA_TAG} Parcel`, customerPhone: '9999999999', takeawayToken: 'QA-1', notes: QA_TAG, items: [soup] } });
  expect(res.status(), await res.text()).toBe(201);
  const o = await res.json();
  expect(o.orderType).toBe('takeaway');
  expect(o.tableNumber).toBeNull();
  const kot = (await kotsOf(o._id))[0];
  expect(kot.kind).toBe('new');
  const bill = await (await manager.post('/api/bills', { data: { orderId: o._id, paymentMode: 'upi', discount: { type: 'amount', value: 50, reason: QA_TAG } } })).json();
  const sub = soup.price * 2;
  expect(bill.discountAmount).toBe(50);
  expect(bill.totalAmount).toBe(sub - 50 + Math.round((sub - 50) * gstRate / 100));
  // A discount bigger than the food amount is capped
  const o2 = await (await manager.post('/api/orders', { data: { orderType: 'takeaway', customerName: `${QA_TAG} Parcel 2`, notes: QA_TAG, items: [await menuItem(manager, 'Plain Chapati', 1)] } })).json();
  const b2 = await (await manager.post('/api/bills', { data: { orderId: o2._id, paymentMode: 'cash', discount: { type: 'amount', value: 5000 } } })).json();
  expect([b2.discountAmount, b2.totalAmount]).toEqual([b2.subtotal, 0]);
});

test('S4/S6 cancel rules: captain cannot cancel; manager cancels a dish and the whole order', async () => {
  const o = await (await waiter.post('/api/orders', { data: { tableNumber: 1602, notes: QA_TAG, items: [await menuItem(waiter, 'Dal Fry', 2), await menuItem(waiter, 'Plain Naan', 2)] } })).json();
  // Captain: cancel endpoint and status "cancelled" must both be refused
  expect((await waiter.post(`/api/orders/${o._id}/cancel`, { data: { items: [{ name: 'Dal Fry', quantity: 1 }], reason: 'x' } })).status()).toBe(403);
  const sneaky = await waiter.put(`/api/orders/${o._id}/status`, { data: { status: 'cancelled' } });
  expect(sneaky.status(), 'captain cancelled a whole order through the status endpoint').toBe(403);

  // Manager cancels one dish with their own reason
  const c = await manager.post(`/api/orders/${o._id}/cancel`, { data: { items: [{ name: 'Dal Fry', quantity: 1 }], reason: `${QA_TAG} too salty` } });
  expect(c.status(), await c.text()).toBe(200);
  const after = await c.json();
  expect(after.items.find((i: { name: string }) => i.name === 'Dal Fry').quantity).toBe(1);
  const log = await (await manager.get(`/api/orders/${o._id}/cancel`)).json();
  expect(log[0]).toEqual(expect.objectContaining({ name: 'Dal Fry', quantity: 1, reason: `${QA_TAG} too salty` }));
  expect((await kotsOf(o._id)).map(k => k.kind)).toContain('cancelled');

  // Cancelling more than ordered is refused
  expect((await manager.post(`/api/orders/${o._id}/cancel`, { data: { items: [{ name: 'Plain Naan', quantity: 9 }], reason: QA_TAG } })).status()).toBe(400);

  // Whole order: order cancelled, table freed, can't be billed
  expect((await manager.post(`/api/orders/${o._id}/cancel`, { data: { wholeOrder: true, reason: QA_TAG } })).status()).toBe(200);
  expect((await tableOf(1602)).status).toBe('available');
  expect((await manager.post('/api/bills', { data: { orderId: o._id, paymentMode: 'cash' } })).status()).toBe(409);
});

test('input validation: bad quantities, unknown / unavailable dishes, bad status, bad discount', async () => {
  const naan = await menuItem(waiter, 'Butter Naan', 1);
  for (const q of [0, -2, 1.5, 1000]) {
    const r = await waiter.post('/api/orders', { data: { tableNumber: 1603, notes: QA_TAG, items: [{ ...naan, quantity: q }] } });
    expect(r.status(), `quantity ${q}`).toBe(400);
  }
  expect((await waiter.post('/api/orders', { data: { tableNumber: 1603, notes: QA_TAG, items: [{ name: 'Not A Dish', quantity: 1 }] } })).status()).toBe(400);
  expect((await waiter.post('/api/orders', { data: { tableNumber: 1603, notes: QA_TAG, items: [{ name: 'Tandoori Pomfret', quantity: 1 }] } })).status()).toBe(400); // switched off
  expect((await waiter.post('/api/orders', { data: { tableNumber: 9999, notes: QA_TAG, items: [naan] } })).status()).toBe(400);
  expect((await waiter.post('/api/orders', { data: { tableNumber: 1603, notes: QA_TAG, items: [] } })).status()).toBe(400);
  expect((await tableOf(1603)).status).toBe('available'); // nothing was created

  const o = await (await waiter.post('/api/orders', { data: { tableNumber: 1603, notes: QA_TAG, items: [naan] } })).json();
  expect((await kitchen.put(`/api/orders/${o._id}/status`, { data: { status: 'flying' } })).status()).toBe(400);
  expect((await manager.post('/api/bills', { data: { orderId: o._id, paymentMode: 'bitcoin' } })).status()).toBe(400);
  expect((await manager.post('/api/bills', { data: { orderId: o._id, paymentMode: 'cash', discount: { type: 'percent', value: 150 } } })).status()).toBe(400);
  await freeTable(admin, 1603);
});

test('merge: order from the joined table, one bill lists both tables, both freed', async () => {
  const m = await waiter.post('/api/tables/merge', { data: { mainTable: 1603, tables: [1604] } });
  expect(m.status(), await m.text()).toBe(200);
  const o = await (await waiter.post('/api/orders', { data: { tableNumber: 1604, notes: QA_TAG, items: [await menuItem(waiter, 'Paneer Tikka Masala', 1)] } })).json();
  expect(o.tableNumber).toBe(1603);
  expect(o.items[0].tableNumber).toBe(1604);
  const kot = (await kotsOf(o._id))[0];
  expect(kot.payload.tables).toBe('16.3 + 16.4');
  expect(kot.payload.items[0].forTable).toBe('16.4');
  const b = await (await manager.post('/api/bills', { data: { orderId: o._id, paymentMode: 'cash' } })).json();
  expect(b.joinedTables).toEqual([1604]);
  expect([(await tableOf(1603)).status, (await tableOf(1604)).status, (await tableOf(1604)).mergedInto]).toEqual(['available', 'available', null]);
});

test('S5 concurrency: two staff order the same free table at once -> ONE order', async () => {
  const [a, b] = await Promise.all([
    waiter.post('/api/orders', { data: { tableNumber: 1602, notes: QA_TAG, items: [await menuItem(waiter, 'Tomato Soup', 1)] } }),
    manager.post('/api/orders', { data: { tableNumber: 1602, notes: QA_TAG, items: [await menuItem(manager, 'Veg. Clear Soup', 1)] } }),
  ]);
  expect([a.status(), b.status()].sort()).toEqual([200, 201]);
  const open = (await (await admin.get('/api/orders?active=true')).json()).filter((o: { tableNumber: number }) => o.tableNumber === 1602);
  expect(open.length).toBe(1);
  expect(open[0].items.map((i: { name: string }) => i.name).sort()).toEqual(['Tomato Soup', 'Veg. Clear Soup']);

  // Two cashiers bill at the same moment -> exactly one bill
  const [x, y] = await Promise.all([
    manager.post('/api/bills', { data: { orderId: open[0]._id, paymentMode: 'cash' } }),
    admin.post('/api/bills', { data: { orderId: open[0]._id, paymentMode: 'cash' } }),
  ]);
  expect([x.status(), y.status()].sort()).toEqual([201, 409]);
});

test('reprint KOT (manager) and KOT not allowed for captain', async () => {
  const o = await (await waiter.post('/api/orders', { data: { tableNumber: 1601, notes: QA_TAG, items: [await menuItem(waiter, 'Steam Rice', 1)] } })).json();
  expect((await waiter.post(`/api/orders/${o._id}/kot`)).status()).toBe(403);
  expect((await manager.post(`/api/orders/${o._id}/kot`)).status()).toBe(201);
  expect((await kotsOf(o._id)).map(k => k.kind)).toEqual(['new', 'reprint']);
  await freeTable(admin, 1601);
});
