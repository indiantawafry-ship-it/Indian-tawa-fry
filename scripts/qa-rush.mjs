// Restaurant rush test — KITCHEN TABLET mode (no KOT printer). QA only.
// 50 test tables (91.1–91.50, made by qa-rush-setup.mjs), parties seated until GUESTS guests have
// eaten, waiters take every order, the kitchen works on the tablet (dish-by-dish Ready), waiters
// serve, cashiers bill. Plus accidents: double taps, lost signal, fast cancels, two waiters on one
// table, two cashiers on one bill, kitchen taps the wrong dish.
// Every order is tagged "QA-TEST"; `node scripts/qa-cleanup.mjs --apply` removes it all.
//
//   node scripts/qa-rush.mjs --base https://your-pos-site.com --guests 300 --parcels 15
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { config } from 'dotenv'; import { createClient } from '@supabase/supabase-js';
config({ path: '.env.local' });

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('base', 'http://localhost:3000').replace(/\/$/, '');
const GUESTS = Number(arg('guests', 300));
const PARCELS = Number(arg('parcels', 15));
const TAG = 'QA-TEST';
const TEST_TABLES = Array.from({ length: 50 }, (_, i) => 9101 + i);
const env = Object.fromEntries(readFileSync('.env.qa.local', 'utf8').split('\n').filter(Boolean).map(l => l.split(/=(.*)/s)));
const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const label = (n) => (n ? `${Math.floor(n / 100)}.${n % 100}` : 'parcel');

// ─── HTTP with timing ────────────────────────────────────────────────────────
const metrics = [];
const routeName = (method, path) => `${method} ${path.split('?')[0].replace(/[0-9a-f-]{36}/g, ':id')}`;
class Staff {
  constructor(key) { this.key = key; this.jar = new Map(); }
  async login() {
    const r = await this.req('POST', '/api/auth/login', { email: env[`QA_${this.key}_EMAIL`], password: env[`QA_${this.key}_PASSWORD`] });
    if (r.status !== 200) throw new Error(`login ${this.key}: ${r.status} ${JSON.stringify(r.body)}`);
    this.name = r.body.user?.name;
    return this;
  }
  async req(method, path, body, { abortAfterMs } = {}) {
    const ctrl = new AbortController();
    const timer = abortAfterMs ? setTimeout(() => ctrl.abort(), abortAfterMs) : null;
    const t0 = performance.now();
    let status = 0, json = null, err = null;
    try {
      const res = await fetch(BASE + path, {
        method,
        headers: { 'Content-Type': 'application/json', cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ') },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
      });
      for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.jar.set(kv.slice(0, i), kv.slice(i + 1)); }
      status = res.status;
      json = await res.json().catch(() => null);
    } catch (e) { err = e.name === 'AbortError' ? 'aborted' : (e.cause?.code || e.message); }
    finally { if (timer) clearTimeout(timer); }
    metrics.push({ route: routeName(method, path), ms: performance.now() - t0, status, err, who: this.key });
    return { status, body: json, err };
  }
}

// ─── shared state & expected ledger ─────────────────────────────────────────
const ledger = new Map();   // orderId -> { expect: {dish: qty}, cancelled, billed, kind, table, guests, waiter }
const events = [];
const chaos = [];
const note = (m) => { events.push(m); };
const addExpect = (id, items, kind, table, extra = {}) => {
  const e = ledger.get(id) || { expect: {}, cancelled: false, billed: null, kind, table, ...extra };
  items.forEach(i => { e.expect[i.name] = (e.expect[i.name] || 0) + i.quantity; });
  ledger.set(id, e);
};

let food = [], drinks = [];
const line = (m, quantity, notes = '') => ({ menuItemId: m._id, name: m.name, price: Number(m.price), quantity, notes });
const uniq = (list) => list.filter((d, i, a) => a.findIndex(x => x.name === d.name) === i);
const foodLines = (n) => uniq(Array.from({ length: n }, () => line(pick(food), rnd(1, 3), Math.random() < 0.2 ? pick(['less spicy', 'no onion', 'extra gravy', 'jain']) : '')));
const drinkName = (re) => drinks.find(d => re.test(d.name));
// What a real party orders to drink: water bottles for the table, some soft drinks, some lime soda
function drinkLines(guests) {
  const out = [];
  if (Math.random() < 0.85) out.push(line(drinkName(/Water/), Math.max(1, Math.ceil(guests / 2))));
  if (Math.random() < 0.6) out.push(line(drinkName(pick([/Coke/, /Sprite/, /Thums/])), rnd(1, 3)));
  if (Math.random() < 0.25) out.push(line(drinkName(/Lime/), rnd(1, 2)));
  return uniq(out);
}
const cartOf = (order) => {
  const m = new Map();
  order.items.forEach(i => { const c = m.get(i.name) || { menuItemId: i.menuItemId, name: i.name, price: i.price, quantity: 0, notes: i.notes || '' }; c.quantity += i.quantity; m.set(i.name, c); });
  return [...m.values()];
};
const qtyMap = (items) => Object.fromEntries(cartOf({ items }).map(c => [c.name, c.quantity]));

const billQueue = [];
const tableQueue = [];
let kitchenStaff;   // the kitchen tablet login
const arrival = []; // { ms, ok } how long until the kitchen tablet showed the order / the new dishes

// The kitchen tablet must show the order with exactly these dishes (it reloads like the screen does)
async function kitchenShows(orderId, want, what) {
  const t0 = performance.now();
  for (let i = 0; i < 25; i++) {
    const r = await kitchenStaff.req('GET', '/api/orders?active=true');
    const o = (r.body || []).find(x => x._id === orderId);
    if (o) {
      const got = qtyMap(o.items);
      if (Object.entries(want).every(([n, q]) => got[n] === q)) { arrival.push({ ms: performance.now() - t0, ok: true }); return true; }
    }
    await sleep(400);
  }
  arrival.push({ ms: performance.now() - t0, ok: false });
  note(`kitchen tablet did NOT show ${what} on order ${orderId.slice(0, 8)} within 10 s`);
  return false;
}

// ─── waiters ─────────────────────────────────────────────────────────────────
const newKey = () => crypto.randomUUID();
async function placeOrder(s, tableNumber, guests, items, opts = {}) {
  await s.req('GET', '/api/menu?available=true');
  return s.req('POST', '/api/orders', { tableNumber, customerCount: guests, notes: TAG, items, requestKey: opts.key || newKey() }, opts);
}

async function addRound(s, orderId, extra) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await s.req('GET', `/api/orders/${orderId}`);
    if (cur.status !== 200) return cur;
    const cart = cartOf(cur.body);
    extra.forEach(x => { const c = cart.find(y => y.name === x.name); if (c) c.quantity += x.quantity; else cart.push({ ...x }); });
    const r = await s.req('PUT', `/api/orders/${orderId}`, { items: cart });
    if (r.status === 409) { note(`edit conflict on order ${orderId.slice(0, 8)} (retried)`); continue; }
    return r;
  }
  return { status: 409 };
}

let guestsSeated = 0;
async function seating(s, tableNumber) {
  const guests = Math.min(rnd(2, 8), Math.max(1, GUESTS - guestsSeated));
  guestsSeated += guests;
  await s.req('GET', '/api/tables');
  const first = [...foodLines(rnd(2, 5)), ...drinkLines(guests)];
  const r = await placeOrder(s, tableNumber, guests, first);
  if (r.status !== 201 && r.status !== 200) { note(`order on table ${label(tableNumber)} failed: ${r.status} ${r.err || r.body?.message}`); tableQueue.push(tableNumber); return; }
  const id = r.body._id;
  addExpect(id, first, 'dine', tableNumber, { guests, waiter: s.key });
  await kitchenShows(id, ledger.get(id).expect, 'the new order');
  await sleep(rnd(300, 1500));
  // more rounds: more food, more water / soft drinks
  for (let round = 0; round < (Math.random() < 0.6 ? (Math.random() < 0.4 ? 2 : 1) : 0); round++) {
    const extra = uniq([...foodLines(rnd(1, 2)), ...(Math.random() < 0.5 ? [line(pick(drinks), rnd(1, 2))] : [])]);
    const a = await addRound(s, id, extra);
    if (a.status === 200) { addExpect(id, extra, 'dine', tableNumber); await kitchenShows(id, ledger.get(id).expect, 'the added dishes'); }
    else note(`add round failed on ${label(tableNumber)}: ${a.status}`);
    await sleep(rnd(200, 1200));
  }
  billQueue.push({ id, table: tableNumber });
}

async function waiter(s) {
  let idleSince = Date.now();
  while (guestsSeated < GUESTS) {
    const t = tableQueue.shift();
    if (t === undefined) {
      if (Date.now() - idleSince > 120_000) { note(`waiter ${s.key} waited 2 min for a free table`); return; }
      await sleep(300);
      continue;
    }
    idleSince = Date.now();
    await seating(s, t).catch(e => note(`waiter ${s.key} crashed on ${label(t)}: ${e.message}`));
  }
}

// Waiters serve what the kitchen marked Ready (the kitchen has no "Served" button any more)
let rushOver = false;
async function serveLoop(s) {
  while (!rushOver || billQueue.length) {
    const r = await s.req('GET', '/api/orders?active=true');
    for (const o of (r.body || []).filter(o => String(o.notes || '').includes(TAG) && o.status === 'ready')) {
      const x = await s.req('PUT', `/api/orders/${o._id}/status`, { status: 'served' });
      if (x.status !== 200 && x.status !== 404) note(`serve failed #${o.orderNumber}: ${x.status}`);
    }
    await sleep(1200);
  }
}

async function parcels(s, n) {
  for (let i = 0; i < n; i++) {
    await s.req('GET', '/api/menu?available=true');
    const items = [...foodLines(rnd(1, 4)), ...(Math.random() < 0.7 ? [line(pick(drinks), rnd(1, 3))] : [])];
    const r = await s.req('POST', '/api/orders', { orderType: 'takeaway', customerName: `${TAG} Parcel ${i + 1}`, customerPhone: '9999999999', takeawayToken: `QA-${i + 1}`, notes: TAG, items: uniq(items), requestKey: newKey() });
    if (r.status !== 201) { note(`parcel ${i + 1} failed: ${r.status}`); continue; }
    addExpect(r.body._id, uniq(items), 'parcel', null);
    await kitchenShows(r.body._id, ledger.get(r.body._id).expect, 'the parcel');
    billQueue.push({ id: r.body._id, table: null });
    await sleep(rnd(200, 800));
  }
}

// ─── kitchen tablet: dish by dish ────────────────────────────────────────────
const kitchenStats = { dishTicks: 0, wrongTapUndone: 0, markAll: 0, failures: 0 };
async function kitchenLoop(s) {
  while (!rushOver || billQueue.length) {
    const r = await s.req('GET', '/api/orders?active=true');
    for (const o of (r.body || []).filter(o => String(o.notes || '').includes(TAG) && ['pending', 'accepted', 'preparing'].includes(o.status))) {
      const todo = o.items.filter(i => !i.served && !i.ready);
      if (!todo.length) continue;
      if (Math.random() < 0.15) {                                   // "Mark All Ready"
        const x = await s.req('PUT', `/api/orders/${o._id}/status`, { status: 'ready' });
        if (x.status === 200) kitchenStats.markAll++; else if (x.status !== 404) { kitchenStats.failures++; note(`kitchen Mark All Ready failed: ${x.status}`); }
        continue;
      }
      const dish = pick(todo);                                      // tap one dish that is done
      let x = await s.req('POST', `/api/orders/${o._id}/items-ready`, { itemIds: [dish._id], ready: true });
      if (x.status === 200) kitchenStats.dishTicks++; else if (x.status !== 404) { kitchenStats.failures++; note(`kitchen tick failed: ${x.status} ${x.body?.message}`); }
      if (x.status === 200 && Math.random() < 0.05) {               // tapped the wrong dish: undo, tap again
        x = await s.req('POST', `/api/orders/${o._id}/items-ready`, { itemIds: [dish._id], ready: false });
        if (x.status === 200) { kitchenStats.wrongTapUndone++; await s.req('POST', `/api/orders/${o._id}/items-ready`, { itemIds: [dish._id], ready: true }); }
      }
    }
    await sleep(800);
  }
}

// ─── cashiers ────────────────────────────────────────────────────────────────
async function cashier(s) {
  while (!rushOver || billQueue.length) {
    const job = billQueue.shift();
    if (!job) { await sleep(400); continue; }
    // the guests eat: bill once the food is served (or after 45 s at most)
    const t0 = Date.now();
    for (;;) {
      const o = await s.req('GET', `/api/orders/${job.id}`);
      if (o.status !== 200 || ['served', 'completed', 'cancelled'].includes(o.body?.status) || Date.now() - t0 > 45_000) break;
      await sleep(1000);
    }
    const e = ledger.get(job.id);
    if (Math.random() < 0.08) {                                      // a dish sent back
      const dish = Object.keys(e.expect).find(k => e.expect[k] > 0);
      const c = await s.req('POST', `/api/orders/${job.id}/cancel`, { items: [{ name: dish, quantity: 1 }], reason: `${TAG} sent back` });
      if (c.status === 200) e.expect[dish] -= 1; else note(`cancel dish failed: ${c.status} ${c.body?.message}`);
    }
    if (Math.random() < 0.03) {                                      // the party leaves
      const c = await s.req('POST', `/api/orders/${job.id}/cancel`, { wholeOrder: true, reason: `${TAG} left` });
      if (c.status === 200) { e.cancelled = true; if (job.table) tableQueue.push(job.table); continue; }
    }
    const discount = Math.random() < 0.2 ? (Math.random() < 0.5 ? { type: 'percent', value: 10, reason: TAG } : { type: 'amount', value: 50, reason: TAG }) : null;
    const mode = pick(['cash', 'cash', 'upi', 'upi', 'card']);
    let b = await s.req('POST', '/api/bills', { orderId: job.id, paymentMode: mode, discount });
    if (b.status === 409 && /changed while/.test(b.body?.message || '')) b = await s.req('POST', '/api/bills', { orderId: job.id, paymentMode: mode, discount });
    if (b.status !== 201) { note(`bill failed for ${label(job.table)}: ${b.status} ${b.body?.message || b.err}`); continue; }
    e.billed = { ...b.body, discountReq: discount };
    if (job.table) tableQueue.push(job.table);
  }
}

async function adminLoop(s) {
  while (!rushOver) {
    await Promise.all([s.req('GET', '/api/reports/dashboard'), s.req('GET', '/api/tables'), s.req('GET', '/api/orders?active=true')]);
    await sleep(5000);
  }
}

// ─── accidents (chaos) ───────────────────────────────────────────────────────
async function accidents(w1, w2, man, man2, tA, tB, tC) {
  const got = async (id) => qtyMap((await man.req('GET', `/api/orders/${id}`)).body.items);
  // 1. Double tap on "Send to Kitchen"
  {
    const items = [...foodLines(2), ...drinkLines(4)];
    const key = newKey();
    const [x, y] = await Promise.all([placeOrder(w1, tA, 4, items, { key }), placeOrder(w1, tA, 4, items, { key })]);
    const id = (x.body || y.body)._id;
    addExpect(id, items, 'dine', tA, { guests: 4 });
    const g = await got(id);
    const dup = items.some(i => g[i.name] !== i.quantity);
    chaos.push({ test: 'Double tap "Send to Kitchen"', result: dup ? 'DUPLICATE dishes on the order' : 'no duplicate', detail: `${x.status}/${y.status}` });
    ledger.get(id).expect = g;
    billQueue.push({ id, table: tA });
  }
  // 2. Signal drops after Send -> waiter sends again
  let idB;
  {
    const items = [...foodLines(2), ...drinkLines(3)];
    const key = newKey();
    await placeOrder(w2, tB, 3, items, { key });
    await sleep(2500);
    const again = await placeOrder(w2, tB, 3, items, { key });
    idB = again.body?._id;
    const g = await got(idB);
    const dup = items.some(i => g[i.name] !== i.quantity);
    chaos.push({ test: 'Signal lost after Send, waiter sends again', result: dup ? 'DUPLICATE dishes on the order' : 'no duplicate', detail: `retry answered ${again.status}` });
    addExpect(idB, [], 'dine', tB, { guests: 3 });
    ledger.get(idB).expect = g;
  }
  // 3. Two waiters add to the same table at the same moment (water on one phone, Coke on the other)
  {
    const before = await got(idB);
    const a1 = [line(drinkName(/Water/), 2)], a2 = [line(drinkName(/Coke/), 1)];
    const [r1, r2] = await Promise.all([addRound(w1, idB, a1), addRound(w2, idB, a2)]);
    const after = await got(idB);
    const lost = [...a1, ...a2].some(d => (after[d.name] || 0) < (before[d.name] || 0) + d.quantity);
    chaos.push({ test: 'Two waiters add drinks to the same table at once', result: lost ? 'LOST an addition' : 'both additions kept', detail: `${r1.status}/${r2.status}` });
    ledger.get(idB).expect = after;
    await kitchenShows(idB, after, 'both waiters\' drinks');
  }
  // 4. Wrong payment mode, then two cashiers bill at once
  {
    const bad = await man.req('POST', '/api/bills', { orderId: idB, paymentMode: 'cheque' });
    const [b1, b2] = await Promise.all([man.req('POST', '/api/bills', { orderId: idB, paymentMode: 'upi' }), man2.req('POST', '/api/bills', { orderId: idB, paymentMode: 'cash' })]);
    const ok = [b1, b2].filter(b => b.status === 201);
    chaos.push({ test: 'Wrong payment mode, then two cashiers bill at once', result: bad.status === 400 && ok.length === 1 ? 'one bill, error handled' : `PROBLEM: ${bad.status}, ${ok.length} bills`, detail: `${bad.status} then ${b1.status}/${b2.status}` });
    if (ok[0]) ledger.get(idB).billed = { ...ok[0].body, discountReq: null };
  }
  // 5. Fast cancel: order sent, guests walk out 1 second later
  {
    const items = [...foodLines(2), line(drinkName(/Water/), 2)];
    const r = await placeOrder(w1, tC, 2, items);
    const id = r.body._id;
    addExpect(id, items, 'dine', tC, { guests: 2 });
    await sleep(1000);
    const c = await man.req('POST', `/api/orders/${id}/cancel`, { wholeOrder: true, reason: `${TAG} walked out` });
    if (c.status === 200) ledger.get(id).cancelled = true;
    const k = ((await kitchenStaff.req('GET', '/api/orders?active=true')).body || []).some(o => o._id === id);
    const t = ((await man.req('GET', '/api/tables')).body || []).find(x => x.tableNumber === tC);
    chaos.push({ test: 'Order cancelled 1 second after sending', result: c.status === 200 && !k && t?.status === 'available' ? 'cancelled, gone from kitchen, table free' : `PROBLEM: cancel ${c.status}, still on kitchen ${k}, table ${t?.status}`, detail: '' });
  }
  // 6. Cancel one dish right after sending (wrong dish tapped by the waiter)
  {
    const items = [...foodLines(3), line(drinkName(/Sprite/), 2)];
    const r = await placeOrder(w2, tC, 3, items);
    const id = r.body._id;
    addExpect(id, items, 'dine', tC, { guests: 3 });
    const c = await man2.req('POST', `/api/orders/${id}/cancel`, { items: [{ name: items[0].name, quantity: items[0].quantity }], reason: `${TAG} wrong dish` });
    if (c.status === 200) ledger.get(id).expect[items[0].name] = 0;
    const g = await got(id);
    chaos.push({ test: 'One dish cancelled right after sending', result: c.status === 200 && !g[items[0].name] ? 'dish removed, rest kept' : `PROBLEM: ${c.status}`, detail: '' });
    const want = Object.fromEntries(Object.entries(ledger.get(id).expect).filter(([, q]) => q > 0));
    await kitchenShows(id, want, 'the order without the cancelled dish');
    billQueue.push({ id, table: tC });
  }
  // 7. A waiter tries to cancel (only admin / manager may)
  {
    const r = await placeOrder(w1, tB, 2, [line(drinkName(/Water/), 1)]);
    const id = r.body._id;
    addExpect(id, [line(drinkName(/Water/), 1)], 'dine', tB, { guests: 2 });
    const c = await w1.req('POST', `/api/orders/${id}/cancel`, { wholeOrder: true, reason: TAG });
    chaos.push({ test: 'Waiter tries to cancel an order', result: c.status === 403 ? 'refused (only admin / manager)' : `PROBLEM: ${c.status}`, detail: '' });
    billQueue.push({ id, table: tB });
  }
}

// ─── run ─────────────────────────────────────────────────────────────────────
const target = BASE.includes('localhost') ? 'local' : 'live';
const kotBefore = (await svc.from('kot_jobs').select('*', { count: 'exact', head: true })).count;
const mode = (await svc.from('restaurants').select('kitchen_mode').eq('active', true).single()).data?.kitchen_mode;
console.log(`Rush on ${BASE}: ${GUESTS} guests on 50 test tables + ${PARCELS} parcels. Kitchen Mode: ${mode}`);
if (mode !== 'tablet') { console.error('Kitchen Mode must be Kitchen Tablet for this test.'); process.exit(1); }
const [admin, manager, manager2, kitchen, ...waiters] = await Promise.all(
  ['ADMIN', 'MANAGER', 'MANAGER2', 'KITCHEN', 'WAITER', 'WAITER2', 'WAITER3', 'WAITER4', 'WAITER5', 'WAITER6'].map(k => new Staff(k).login()));
kitchenStaff = kitchen;
const fullMenu = (await admin.req('GET', '/api/menu?available=true')).body.filter(m => Number(m.price) > 0);
drinks = fullMenu.filter(m => /\(QA-TEST\)$/.test(m.name));
food = fullMenu.filter(m => !/\(QA-TEST\)$/.test(m.name));
if (drinks.length < 5) { console.error('Test drinks missing: run qa-rush-setup.mjs'); process.exit(1); }
const free = (await admin.req('GET', '/api/tables')).body.filter(t => TEST_TABLES.includes(t.tableNumber) && t.status === 'available').map(t => t.tableNumber);
if (free.length < 50) { console.error(`Only ${free.length} free test tables`); process.exit(1); }
const chaosTables = free.splice(0, 3);
const startedAt = new Date();
tableQueue.push(...free);
const t0 = performance.now();
const workers = [
  ...waiters.map(w => waiter(w)),
  parcels(manager2, PARCELS),
  accidents(waiters[0], waiters[1], manager, manager2, ...chaosTables),
];
const bg = [kitchenLoop(kitchen), serveLoop(waiters[2]), serveLoop(waiters[3]), cashier(manager), cashier(manager2), cashier(admin), adminLoop(admin)];
await Promise.all(workers);
while (billQueue.length) await sleep(500);
await sleep(4000);
rushOver = true;
await Promise.all(bg);
const seconds = (performance.now() - t0) / 1000;

// ─── verify everything ───────────────────────────────────────────────────────
const allOrders = [];
for (const st of ['completed', 'cancelled']) allOrders.push(...((await admin.req('GET', `/api/orders?status=${st}`)).body || []));
allOrders.push(...((await admin.req('GET', '/api/orders?active=true')).body || []));
const qaOrders = allOrders.filter(o => String(o.notes || '').includes(TAG) && new Date(o.createdAt) >= startedAt);
const bills = (await admin.req('GET', '/api/bills')).body || [];
const issues = [];
const drinkTotals = {};   // drink -> { ordered, onBills }
for (const [id, e] of ledger) {
  const o = qaOrders.find(x => x._id === id);
  if (!o) { issues.push(`LOST order ${id.slice(0, 8)} (table ${label(e.table)})`); continue; }
  const got = qtyMap(o.items);
  const want = Object.fromEntries(Object.entries(e.expect).filter(([, q]) => q > 0));
  if (!e.cancelled && JSON.stringify(Object.entries(got).sort()) !== JSON.stringify(Object.entries(want).sort())) issues.push(`order #${o.orderNumber} dishes differ: want ${JSON.stringify(want)} got ${JSON.stringify(got)}`);
  if (e.cancelled && o.status !== 'cancelled') issues.push(`order #${o.orderNumber} should be cancelled, is ${o.status}`);
  if (e.billed) {
    const b = bills.find(x => x.orderId === id) || e.billed;
    const sub = Object.entries(want).reduce((n, [name, q]) => n + Number(fullMenu.find(m => m.name === name).price) * q, 0);
    const d = e.billed.discountReq;
    const disc = !d ? 0 : d.type === 'percent' ? Math.round(sub * d.value / 100) : Math.min(sub, d.value);
    const gst = Math.round((sub - disc) * Number(b.gstRate) / 100);
    if (b.subtotal !== sub || b.discountAmount !== disc || b.totalAmount !== sub - disc + gst) issues.push(`bill ${b.dailyBillNumber} wrong: sub ${b.subtotal}/${sub} disc ${b.discountAmount}/${disc} total ${b.totalAmount}/${sub - disc + gst}`);
    const onBill = qtyMap(b.items || []);
    for (const [name, q] of Object.entries(want)) if (onBill[name] !== q) issues.push(`bill ${b.dailyBillNumber}: ${name} ×${onBill[name] || 0} on the bill, ordered ×${q}`);
    for (const dk of drinks) {
      const t = (drinkTotals[dk.name] ||= { ordered: 0, onBills: 0 });
      t.ordered += want[dk.name] || 0; t.onBills += onBill[dk.name] || 0;
    }
    if (o.status !== 'completed') issues.push(`order #${o.orderNumber} billed but status ${o.status}`);
  } else if (!e.cancelled) issues.push(`order #${o.orderNumber} (table ${label(e.table)}) never billed`);
}
qaOrders.filter(o => !ledger.has(o._id)).forEach(o => issues.push(`UNEXPECTED extra order #${o.orderNumber} (table ${label(o.tableNumber)}) — duplicate?`));
const perTable = new Map(); qaOrders.filter(o => !['completed', 'cancelled'].includes(o.status) && o.tableNumber).forEach(o => perTable.set(o.tableNumber, (perTable.get(o.tableNumber) || 0) + 1));
[...perTable].filter(([, n]) => n > 1).forEach(([t, n]) => issues.push(`table ${label(t)} has ${n} open orders`));
const leftBusy = ((await admin.req('GET', '/api/tables')).body || []).filter(t => TEST_TABLES.includes(t.tableNumber) && t.status !== 'available');
if (leftBusy.length) issues.push(`test tables still busy after the rush: ${leftBusy.map(t => label(t.tableNumber)).join(', ')}`);
// reports vs bills
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const daily = (await admin.req('GET', `/api/reports/daily?date=${day}`)).body;
const todays = bills.filter(b => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(b.createdAt)) === day);
const sumBills = todays.reduce((n, b) => n + Number(b.totalAmount), 0);
if (Number(daily.totalRevenue) !== sumBills) issues.push(`daily report revenue ${daily.totalRevenue} != sum of today's bills ${sumBills}`);
const dupNos = todays.map(b => b.dailyBillNumber).filter((n, i, a) => a.indexOf(n) !== i);
if (dupNos.length) issues.push(`duplicate daily bill numbers: ${dupNos}`);
// Tablet mode: no KOT slips may have been made
const kotAfter = (await svc.from('kot_jobs').select('*', { count: 'exact', head: true })).count;
if (kotAfter !== kotBefore) issues.push(`Kitchen Tablet mode but ${kotAfter - kotBefore} KOT slips were made`);
// every dish of every served order was ticked by the kitchen
const served = qaOrders.filter(o => o.status === 'completed' && o.items.length);
const notTicked = served.filter(o => o.items.some(i => !i.ready && !i.served));

// ─── speed ───────────────────────────────────────────────────────────────────
const byRoute = {};
metrics.forEach(m => (byRoute[m.route] ||= []).push(m));
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
const speed = Object.entries(byRoute).map(([route, ms]) => {
  const t = ms.map(m => m.ms).sort((a, b) => a - b);
  return { route, count: ms.length, p50: Math.round(pct(t, 0.5)), p95: Math.round(pct(t, 0.95)), max: Math.round(t[t.length - 1]), serverErrors: ms.filter(m => m.status >= 500).length, networkErrors: ms.filter(m => m.err && m.err !== 'aborted').length };
}).sort((a, b) => b.count - a.count);
const all = metrics.map(m => m.ms).sort((a, b) => a - b);
const arr = arrival.map(a => a.ms).sort((a, b) => a - b);
const summary = {
  target: BASE, minutes: +(seconds / 60).toFixed(1), staff: { waiters: waiters.length, kitchen: 1, cashiers: 3, admin: 1 },
  requests: metrics.length, requestsPerMinute: Math.round(metrics.length / (seconds / 60)),
  overall: { p50: Math.round(pct(all, 0.5)), p95: Math.round(pct(all, 0.95)), max: Math.round(all[all.length - 1]) },
  guests: [...ledger.values()].reduce((n, e) => n + (e.guests || 0), 0),
  orders: { total: qaOrders.length, dineIn: qaOrders.filter(o => o.tableNumber).length, parcels: qaOrders.filter(o => !o.tableNumber).length, billed: [...ledger.values()].filter(e => e.billed).length, cancelled: [...ledger.values()].filter(e => e.cancelled).length },
  tablesUsed: new Set(qaOrders.map(o => o.tableNumber).filter(Boolean)).size,
  kitchenTablet: { checks: arrival.length, shownWithin10s: arrival.filter(a => a.ok).length, p50ms: Math.round(pct(arr, 0.5)), p95ms: Math.round(pct(arr, 0.95)), ...kitchenStats, ordersWithUntickedDishes: notTicked.length, kotSlipsMade: kotAfter - kotBefore },
  drinks: drinkTotals,
  editConflictsHandled: events.filter(e => /edit conflict/.test(e)).length,
  serverErrors: metrics.filter(m => m.status >= 500).length,
  networkErrors: metrics.filter(m => m.err && m.err !== 'aborted').length,
  chaos, problemsDuringRun: events.filter(e => !/edit conflict/.test(e)), integrityIssues: issues, speed,
};
mkdirSync('e2e/results', { recursive: true });
writeFileSync(`e2e/results/rush-${target}.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, speed: summary.speed.slice(0, 12) }, null, 1));
