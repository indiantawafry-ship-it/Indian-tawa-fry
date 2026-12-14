import { test, expect, type APIRequestContext } from '@playwright/test';
import { api, QA_TAG } from '../qa';

// Phase 4 — create / read / update / delete for every other module. Every record is named
// "QA-TEST ..." and deleted again by the test itself (cleanup script is the safety net).

let admin: APIRequestContext, manager: APIRequestContext;
test.beforeAll(async () => { [admin, manager] = await Promise.all([api('admin'), api('manager')]); });
test.afterAll(async () => { await Promise.all([admin, manager].map(c => c.dispose())); });

const ok = async (r: { status(): number; text(): Promise<string> }, code = 200) => {
  expect(r.status(), await r.text()).toBe(code);
};

test('categories + dishes CRUD (manager); guests never see a switched-off dish', async () => {
  const catName = `${QA_TAG} Category ${Date.now()}`;
  const cr = await manager.post('/api/categories', { data: { name: catName, icon: '🧪' } });
  await ok(cr, 201);
  const cat = await cr.json();
  expect((await manager.post('/api/categories', { data: { name: catName } })).status()).toBe(400); // duplicate

  const dishName = `${QA_TAG} Dish ${Date.now()}`;
  const dr = await manager.post('/api/menu', { data: { name: dishName, category: catName, price: 123.5, description: 'qa', available: false, isVeg: true } });
  await ok(dr, 201);
  const dish = await dr.json();
  expect((await manager.post('/api/menu', { data: { name: dishName, category: catName, price: 1 } })).status()).toBe(400); // duplicate
  expect((await manager.post('/api/menu', { data: { name: 'x', category: catName, price: -5 } })).status()).toBe(400);    // bad price
  const guestMenu = await (await (await api(null)).get('/api/menu')).json();
  expect(guestMenu.some((m: { name: string }) => m.name === dishName)).toBe(false);

  await ok(await manager.put(`/api/menu/${dish._id}`, { data: { price: 150, isVeg: false } }));
  const all = await (await manager.get('/api/menu')).json();
  expect(all.find((m: { _id: string }) => m._id === dish._id)).toEqual(expect.objectContaining({ price: 150, isVeg: false, available: false }));

  // Category with dishes can't be deleted; rename works and moves the dish along
  expect((await manager.delete(`/api/categories/${cat._id}`)).status()).toBe(400);
  await ok(await manager.put(`/api/categories/${cat._id}`, { data: { name: `${catName} R` } }));
  const moved = (await (await manager.get('/api/menu')).json()).find((m: { _id: string }) => m._id === dish._id);
  expect(moved.category).toBe(`${catName} R`);

  await ok(await manager.delete(`/api/menu/${dish._id}`));
  await ok(await manager.delete(`/api/categories/${cat._id}`));
  expect((await (await manager.get('/api/menu')).json()).some((m: { _id: string }) => m._id === dish._id)).toBe(false);
});

test('tables CRUD: 1.1-style number, AC/Non-AC section, duplicates refused', async () => {
  const r = await manager.post('/api/tables', { data: { tableNumber: '99.9', capacity: 6, section: 'non_ac' } });
  await ok(r, 201);
  const t = await r.json();
  expect([t.tableNumber, t.capacity, t.section, t.status]).toEqual([9909, 6, 'non_ac', 'available']);
  expect((await manager.post('/api/tables', { data: { tableNumber: '99.9' } })).status()).toBe(400);
  expect((await manager.post('/api/tables', { data: { tableNumber: 'abc' } })).status()).toBe(400);
  expect((await manager.post('/api/tables', { data: { tableNumber: '150' } })).status()).toBe(400); // plain 100+ would clash with 1.x
  await ok(await manager.put(`/api/tables/${t._id}`, { data: { capacity: 2, section: 'ac' } }));
  const after = (await (await manager.get('/api/tables')).json()).find((x: { _id: string }) => x._id === t._id);
  expect([after.capacity, after.section]).toEqual([2, 'ac']);
  expect((await (await api('waiter')).put(`/api/tables/${t._id}`, { data: { section: 'non_ac' } })).status()).toBe(403); // captain can't move sections
  await ok(await manager.delete(`/api/tables/${t._id}`));
});

test('staff CRUD (admin): create, change role, deactivate, delete; weak password refused', async () => {
  const email = `qa.temp.${Date.now()}@pos-qa.test`;
  expect((await admin.post('/api/users', { data: { name: `${QA_TAG} Temp`, email, password: 'short', role: 'waiter' } })).status()).toBe(400);
  expect((await admin.post('/api/users', { data: { name: `${QA_TAG} Temp`, email, password: 'longenough1', role: 'superuser' } })).status()).toBe(400);
  const r = await admin.post('/api/users', { data: { name: `${QA_TAG} Temp`, email, password: 'QaTemp!2026x', role: 'waiter' } });
  await ok(r, 201);
  const u = await r.json();
  expect((await admin.post('/api/users', { data: { name: 'dup', email, password: 'QaTemp!2026x', role: 'waiter' } })).status()).toBe(400);
  await ok(await admin.put(`/api/users/${u._id}`, { data: { role: 'kitchen' } }));
  await ok(await admin.put(`/api/users/${u._id}`, { data: { active: false } }));
  // A deactivated account can't log in
  const login = await (await api(null)).post('/api/auth/login', { data: { email, password: 'QaTemp!2026x' } });
  expect(login.status()).not.toBe(200);
  await ok(await admin.delete(`/api/users/${u._id}`));
  const list = await (await admin.get('/api/users')).json();
  expect(list.some((x: { _id: string }) => x._id === u._id)).toBe(false);
});

test('discount offers: create, overlap refused, list, delete', async () => {
  const d = (n: number) => { const x = new Date(Date.now() + n * 86400000); return x.toISOString().slice(0, 10); };
  const r = await admin.post('/api/discount-days', { data: { from: d(300), to: d(302), percent: 7, reason: QA_TAG } });
  await ok(r, 201);
  const offer = await r.json();
  expect((await admin.post('/api/discount-days', { data: { from: d(301), to: d(305), percent: 5, reason: QA_TAG } })).status()).toBe(400);
  expect((await admin.post('/api/discount-days', { data: { from: d(-3), to: d(-1), percent: 5, reason: QA_TAG } })).status()).toBe(400);
  expect((await admin.post('/api/discount-days', { data: { from: d(310), to: d(309), percent: 5, reason: QA_TAG } })).status()).toBe(400);
  const list = await (await manager.get('/api/discount-days')).json();
  expect(list.days.some((x: { _id: string }) => x._id === offer._id)).toBe(true);
  await ok(await admin.delete(`/api/discount-days/${offer._id}`));
});

test('settings: invalid values refused, unchanged when nothing sent', async () => {
  const before = await (await admin.get('/api/restaurant')).json();
  expect((await admin.put('/api/restaurant', { data: { gstRate: 50 } })).status()).toBe(400);
  expect((await admin.put('/api/restaurant', { data: { gstNumber: 'ABC' } })).status()).toBe(400);
  expect((await admin.put('/api/restaurant', { data: { googleReviewUrl: 'javascript:alert(1)' } })).status()).toBe(400);
  expect((await admin.put('/api/restaurant', { data: { name: '' } })).status()).toBe(400);
  await ok(await admin.put('/api/restaurant', { data: {} }));
  const after = await (await admin.get('/api/restaurant')).json();
  expect(after).toEqual(before);
});

test('the waiting queue is removed (no page, no API)', async () => {
  for (const path of ['/api/waitlist', `/api/waitlist/00000000-0000-4000-8000-000000000000`]) {
    expect((await admin.get(path)).status()).toBe(404);
  }
  expect((await admin.get('/queue')).status()).toBe(404);
});

test('reports: today matches the bills; dashboard and monthly load', async () => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const daily = await (await admin.get(`/api/reports/daily?date=${day}`)).json();
  const bills = (await (await admin.get('/api/bills')).json()).filter((b: { createdAt: string }) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(b.createdAt)) === day);
  const sum = bills.reduce((n: number, b: { totalAmount: number }) => n + Number(b.totalAmount), 0);
  expect(Number(daily.totalRevenue)).toBe(sum);
  expect((await admin.get(`/api/reports/monthly?year=${day.slice(0, 4)}`)).status()).toBe(200);
  expect((await admin.get(`/api/reports/daywise?year=${day.slice(0, 4)}`)).status()).toBe(200);
  const dash = await admin.get('/api/reports/dashboard');
  expect(dash.status()).toBe(200);
});
