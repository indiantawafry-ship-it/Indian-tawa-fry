// Peak-hour rush simulator (QA). Many staff at once on many tables, plus real-life accidents.
// Every order is tagged "QA-TEST"; `node scripts/qa-cleanup.mjs --apply` removes it all.
//
//   node scripts/qa-peak.mjs --base https://your-pos-site.vercel.app --seatings 80 --parcels 20
//   node scripts/qa-peak.mjs --base http://localhost:3100 --seatings 40 --parcels 10 --kot
//
// Writes a JSON result to e2e/results/peak-<target>.json and prints a summary.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('base', 'http://localhost:3100').replace(/\/$/, '');
const SEATINGS = Number(arg('seatings', 60));
const PARCELS = Number(arg('parcels', 15));
const KOT = process.argv.includes('--kot');
const TAG = 'QA-TEST';
const env = Object.fromEntries(readFileSync('.env.qa.local', 'utf8').split('\n').filter(Boolean).map(l => l.split(/=(.*)/s)));
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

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
const ledger = new Map();   // orderId -> { expect: {dish: qty}, cancelled, billed, kind, table }
const events = [];          // problems seen during the run
const chaos = [];           // accident scenarios and their outcome
const note = (m) => { events.push(m); };
const addExpect = (id, items, kind, table) => {
  const e = ledger.get(id) || { expect: {}, cancelled: false, billed: null, kind, table };
  items.forEach(i => { e.expect[i.name] = (e.expect[i.name] || 0) + i.quantity; });
  ledger.set(id, e);
};

let menu = [];
const dishes = (n) => Array.from({ length: n }, () => {
  const m = pick(menu);
  return { menuItemId: m._id, name: m.name, price: Number(m.price), quantity: rnd(1, 3), notes: Math.random() < 0.2 ? pick(['less spicy', 'no onion', 'extra gravy', 'jain']) : '' };
}).filter((d, i, a) => a.findIndex(x => x.name === d.name) === i);
const cartOf = (order) => {
  const m = new Map();
  order.items.forEach(i => { const c = m.get(i.name) || { menuItemId: i.menuItemId, name: i.name, price: i.price, quantity: 0, notes: i.notes || '' }; c.quantity += i.quantity; m.set(i.name, c); });
  return [...m.values()];
};

const billQueue = [];
const tableQueue = [];

// ─── staff behaviour ─────────────────────────────────────────────────────────
async function captainOpenScreen(s) {
  await s.req('GET', '/api/tables');
}

// Like the app: every "Send to Kitchen" carries a request key; a repeat of the same send reuses it
const newKey = () => crypto.randomUUID();
async function placeOrder(s, tableNumber, items, opts = {}) {
  await s.req('GET', '/api/menu?available=true');                     // order screen opens
  const r = await s.req('POST', '/api/orders', { tableNumber, customerCount: rnd(2, 6), notes: TAG, items, requestKey: opts.key || newKey() }, opts);
  return r;
}

async function addRound(s, orderId, extra) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await s.req('GET', '/api/menu?available=true');
    const cur = await s.req('GET', `/api/orders/${orderId}`);
    if (cur.status !== 200) return cur;
    const cart = cartOf(cur.body);
    extra.forEach(x => { const c = cart.find(y => y.name === x.name); if (c) c.quantity += x.quantity; else cart.push({ ...x }); });
    const r = await s.req('PUT', `/api/orders/${orderId}`, { items: cart });
    if (r.status === 409) { note(`edit conflict on order ${orderId.slice(0, 8)} (retried)`); continue; }   // someone else edited at the same moment
    return r;
  }
  return { status: 409 };
}

async function captainSeating(s, tableNumber) {
  await captainOpenScreen(s);
  const first = dishes(rnd(2, 5));
  const r = await placeOrder(s, tableNumber, first);
  if (r.status !== 201 && r.status !== 200) { note(`order on table ${tableNumber} failed: ${r.status} ${r.err || r.body?.message}`); return; }
  const id = r.body._id;
  addExpect(id, first, 'dine', tableNumber);
  await sleep(rnd(300, 1500));
  for (let round = 0; round < (Math.random() < 0.6 ? (Math.random() < 0.4 ? 2 : 1) : 0); round++) {
    const extra = dishes(rnd(1, 2));
    const a = await addRound(s, id, extra);
    if (a.status === 200) addExpect(id, extra, 'dine', tableNumber); else note(`add round failed on ${tableNumber}: ${a.status}`);
    await sleep(rnd(200, 1200));
  }
  billQueue.push({ id, table: tableNumber });
}

let dineStarted = 0;
async function captain(s) {
  let idleSince = Date.now();
  while (dineStarted < SEATINGS) {
    const t = tableQueue.shift();
    if (t === undefined) {                                  // all tables busy: wait for one to be billed
      if (Date.now() - idleSince > 90_000) { note(`captain ${s.key} waited 90 s for a free table`); return; }
      await sleep(300);
      continue;
    }
    idleSince = Date.now();
    dineStarted++;
    await captainSeating(s, t).catch(e => note(`captain ${s.key} crashed on ${t}: ${e.message}`));
  }
}

async function parcels(s, n) {
  for (let i = 0; i < n; i++) {
    await s.req('GET', '/api/menu?available=true');
    const items = dishes(rnd(1, 4));
    const r = await s.req('POST', '/api/orders', { orderType: 'takeaway', customerName: `${TAG} Parcel ${i + 1}`, customerPhone: '9999999999', takeawayToken: `QA-${i + 1}`, notes: TAG, items, requestKey: newKey() });
    if (r.status !== 201) { note(`parcel ${i + 1} failed: ${r.status}`); continue; }
    addExpect(r.body._id, items, 'parcel', null);
    billQueue.push({ id: r.body._id, table: null });
    await sleep(rnd(200, 800));
  }
}

let rushOver = false;
async function kitchenLoop(s) {
  const done = new Map();
  while (!rushOver || billQueue.length) {
    const r = await s.req('GET', '/api/orders?active=true');
    for (const o of (r.body || []).filter(o => String(o.notes || '').includes(TAG))) {
      const next = { pending: 'preparing', preparing: 'ready', ready: 'served' }[o.status];
      if (next && (done.get(o._id) || 0) < 3) { await s.req('PUT', `/api/orders/${o._id}/status`, { status: next }); done.set(o._id, (done.get(o._id) || 0) + 1); }
    }
    await sleep(1500);
  }
}

async function cashier(s) {
  while (!rushOver || billQueue.length) {
    const job = billQueue.shift();
    if (!job) { await sleep(400); continue; }
    await sleep(rnd(200, 1500));
    await s.req('GET', '/api/orders?active=true');                     // billing screen
    const e = ledger.get(job.id);
    // 8% of tables: the guest sends a dish back -> manager cancels one
    if (Math.random() < 0.08) {
      const dish = Object.keys(e.expect).find(k => e.expect[k] > 0);
      const c = await s.req('POST', `/api/orders/${job.id}/cancel`, { items: [{ name: dish, quantity: 1 }], reason: `${TAG} sent back` });
      if (c.status === 200) e.expect[dish] -= 1; else note(`cancel dish failed: ${c.status} ${c.body?.message}`);
    }
    // 3%: the party leaves -> whole order cancelled
    if (Math.random() < 0.03) {
      const c = await s.req('POST', `/api/orders/${job.id}/cancel`, { wholeOrder: true, reason: `${TAG} left` });
      if (c.status === 200) { e.cancelled = true; if (job.table) tableQueue.push(job.table); continue; }
    }
    const discount = Math.random() < 0.2 ? (Math.random() < 0.5 ? { type: 'percent', value: 10, reason: TAG } : { type: 'amount', value: 50, reason: TAG }) : null;
    const mode = pick(['cash', 'cash', 'upi', 'upi', 'card']);
    let b = await s.req('POST', '/api/bills', { orderId: job.id, paymentMode: mode, discount });
    if (b.status === 409 && /changed while/.test(b.body?.message || '')) b = await s.req('POST', '/api/bills', { orderId: job.id, paymentMode: mode, discount });
    if (b.status !== 201) { note(`bill failed for ${job.table ?? 'parcel'}: ${b.status} ${b.body?.message || b.err}`); continue; }
    e.billed = { ...b.body, discountReq: discount };
    await s.req('GET', '/api/bills');
    if (job.table) tableQueue.push(job.table);                         // table turns over for the next party
  }
}

async function adminLoop(s) {
  while (!rushOver) {
    await Promise.all([s.req('GET', '/api/reports/dashboard'), s.req('GET', '/api/tables'), s.req('GET', '/api/orders?active=true')]);
    await sleep(5000);
  }
}

// ─── accidents (chaos) ───────────────────────────────────────────────────────
async function accidents(cap, cap2, man, man2, tableA, tableB) {
  // 1. Double tap on "Send to Kitchen" (two identical requests at the same moment)
  {
    const items = dishes(2);
    const key = newKey();
    const [x, y] = await Promise.all([placeOrder(cap, tableA, items, { key }), placeOrder(cap, tableA, items, { key })]);
    const id = (x.body || y.body)._id;
    addExpect(id, items, 'dine', tableA);
    const o = (await man.req('GET', `/api/orders/${id}`)).body;
    const got = Object.fromEntries(cartOf(o).map(c => [c.name, c.quantity]));
    const dup = items.some(i => got[i.name] !== i.quantity);
    chaos.push({ test: 'Double tap "Send to Kitchen"', result: dup ? 'DUPLICATE dishes on the order' : 'no duplicate', detail: `${x.status}/${y.status}, wanted ${JSON.stringify(Object.fromEntries(items.map(i => [i.name, i.quantity])))}, got ${JSON.stringify(got)}` });
    ledger.get(id).expect = got; // keep the ledger in step for the bill check
    billQueue.push({ id, table: tableA });
  }
  // 2. Network drops right after "Send" (request reaches the server, phone gets no answer) -> captain sends again
  {
    const items = dishes(2);
    // the order reaches the server, but the answer never reaches the phone (signal drops)
    const key = newKey();
    const first = await placeOrder(cap2, tableB, items, { key });
    first.err = `answer lost (server said ${first.status})`;
    await sleep(2500);
    const again = await placeOrder(cap2, tableB, items, { key });
    const id = again.body?._id;
    const o = (await man.req('GET', `/api/orders/${id}`)).body;
    const got = Object.fromEntries(cartOf(o).map(c => [c.name, c.quantity]));
    const dup = items.some(i => got[i.name] !== i.quantity);
    chaos.push({ test: 'Network drop after Send, captain sends again', result: dup ? 'DUPLICATE dishes on the order' : 'no duplicate', detail: `first: ${first.err || first.status}, retry: ${again.status}, wanted ${JSON.stringify(Object.fromEntries(items.map(i => [i.name, i.quantity])))}, got ${JSON.stringify(got)}` });
    addExpect(id, [], 'dine', tableB);
    ledger.get(id).expect = got;
    // 3. Two captains add to the same table at the same moment
    const a1 = dishes(1), a2 = dishes(1).map(d => ({ ...d, name: d.name === a1[0].name ? menu.find(m => m.name !== a1[0].name).name : d.name }));
    a2.forEach(d => { const m = menu.find(x => x.name === d.name); d.menuItemId = m._id; d.price = Number(m.price); });
    const [r1, r2] = await Promise.all([addRound(cap, id, a1), addRound(cap2, id, a2)]);
    const o2 = (await man.req('GET', `/api/orders/${id}`)).body;
    const got2 = Object.fromEntries(cartOf(o2).map(c => [c.name, c.quantity]));
    const lost = [...a1, ...a2].some(d => (got2[d.name] || 0) < (got[d.name] || 0) + d.quantity);
    chaos.push({ test: 'Two captains add to the same table at once', result: lost ? 'LOST an addition' : 'both additions kept', detail: `${r1.status}/${r2.status}` });
    ledger.get(id).expect = got2;
    // 4. Payment error then retry, and double tap on "Generate Bill"
    const bad = await man.req('POST', '/api/bills', { orderId: id, paymentMode: 'cheque' });
    const [b1, b2] = await Promise.all([man.req('POST', '/api/bills', { orderId: id, paymentMode: 'upi' }), man2.req('POST', '/api/bills', { orderId: id, paymentMode: 'cash' })]);
    const bills = [b1, b2].filter(b => b.status === 201);
    chaos.push({ test: 'Wrong payment mode, then two cashiers bill at once', result: bad.status === 400 && bills.length === 1 ? 'one bill, error handled' : `PROBLEM: ${bad.status}, ${bills.length} bills`, detail: `${bad.status} then ${b1.status}/${b2.status}` });
    if (bills[0]) ledger.get(id).billed = { ...bills[0].body, discountReq: null };
    // 5. Captain opens a table another captain just ordered on (stale screen)
    const s1 = dishes(1);
    const stale = await placeOrder(cap, tableB, s1);   // tableB is now free again after the bill
    const stale2 = await placeOrder(cap2, tableB, dishes(1));
    const open = ((await man.req('GET', '/api/orders?active=true')).body || []).filter(o => o.tableNumber === tableB);
    chaos.push({ test: 'Two captains start the same free table (stale screens)', result: open.length === 1 ? 'one order, both rounds on it' : `PROBLEM: ${open.length} open orders`, detail: `${stale.status}/${stale2.status}` });
    if (open[0]) { addExpect(open[0]._id, [], 'dine', tableB); ledger.get(open[0]._id).expect = Object.fromEntries(cartOf(open[0]).map(c => [c.name, c.quantity])); billQueue.push({ id: open[0]._id, table: tableB }); }
  }
}

// ─── run ─────────────────────────────────────────────────────────────────────
const target = BASE.includes('localhost') ? 'local' : 'live';
console.log(`Rush on ${BASE}: ${SEATINGS} table seatings + ${PARCELS} parcels, KOT check ${KOT ? 'on' : 'off'}`);
const [admin, manager, manager2, kitchen, ...caps] = await Promise.all(
  ['ADMIN', 'MANAGER', 'MANAGER2', 'KITCHEN', 'WAITER', 'WAITER2', 'WAITER3', 'WAITER4', 'WAITER5', 'WAITER6'].map(k => new Staff(k).login()));
menu = (await admin.req('GET', '/api/menu?available=true')).body.filter(m => Number(m.price) > 0);
const tables = (await admin.req('GET', '/api/tables')).body.filter(t => t.status === 'available' && !t.mergedInto).map(t => t.tableNumber);
const chaosTables = tables.splice(0, 2);
const startedAt = new Date();
// every free table is in rotation; billed tables come back for the next party until SEATINGS
tableQueue.push(...tables);
const t0 = performance.now();
const workers = [
  ...caps.map(c => captain(c)),
  parcels(manager2, PARCELS),
  accidents(caps[0], caps[1], manager, manager2, chaosTables[0], chaosTables[1]),
];
const bg = [kitchenLoop(kitchen), cashier(manager), cashier(manager2), adminLoop(admin)];
await Promise.all(workers);
// wait for the cashiers to finish
while (billQueue.length) await sleep(500);
await sleep(3000);
rushOver = true;
await Promise.all(bg);
const seconds = (performance.now() - t0) / 1000;

// ─── verify against the database (through the API) ───────────────────────────
const allOrders = [];
for (const st of ['completed', 'cancelled']) allOrders.push(...((await admin.req('GET', `/api/orders?status=${st}`)).body || []));
allOrders.push(...((await admin.req('GET', '/api/orders?active=true')).body || []));
const qaOrders = allOrders.filter(o => String(o.notes || '').includes(TAG) && new Date(o.createdAt) >= startedAt);
const bills = (await admin.req('GET', '/api/bills')).body || [];
const issues = [];
for (const [id, e] of ledger) {
  const o = qaOrders.find(x => x._id === id);
  if (!o) { issues.push(`LOST order ${id.slice(0, 8)} (table ${e.table ?? 'parcel'})`); continue; }
  const got = Object.fromEntries(cartOf(o).map(c => [c.name, c.quantity]));
  const want = Object.fromEntries(Object.entries(e.expect).filter(([, q]) => q > 0));
  if (!e.cancelled && JSON.stringify(Object.entries(got).sort()) !== JSON.stringify(Object.entries(want).sort())) issues.push(`order #${o.orderNumber} dishes differ: want ${JSON.stringify(want)} got ${JSON.stringify(got)}`);
  if (e.cancelled && o.status !== 'cancelled') issues.push(`order #${o.orderNumber} should be cancelled, is ${o.status}`);
  if (e.billed) {
    const b = bills.find(x => x.orderId === id);
    if (!b) { issues.push(`order #${o.orderNumber} billed but bill missing`); continue; }
    const sub = Object.entries(want).reduce((n, [name, q]) => n + Number(menu.find(m => m.name === name).price) * q, 0);
    const d = e.billed.discountReq;
    const disc = !d ? 0 : d.type === 'percent' ? Math.round(sub * d.value / 100) : Math.min(sub, d.value);
    const gst = Math.round((sub - disc) * Number(b.gstRate) / 100);
    if (b.subtotal !== sub || b.discountAmount !== disc || b.totalAmount !== sub - disc + gst) issues.push(`bill ${b.dailyBillNumber} wrong: sub ${b.subtotal}/${sub} disc ${b.discountAmount}/${disc} total ${b.totalAmount}/${sub - disc + gst}`);
    if (o.status !== 'completed') issues.push(`order #${o.orderNumber} billed but status ${o.status}`);
  }
}
const extra = qaOrders.filter(o => !ledger.has(o._id));
extra.forEach(o => issues.push(`UNEXPECTED extra order #${o.orderNumber} (table ${o.tableNumber}) — duplicate?`));
const perTable = new Map(); qaOrders.filter(o => !['completed', 'cancelled'].includes(o.status) && o.tableNumber).forEach(o => perTable.set(o.tableNumber, (perTable.get(o.tableNumber) || 0) + 1));
[...perTable].filter(([, n]) => n > 1).forEach(([t, n]) => issues.push(`table ${t} has ${n} open orders`));
// sales report vs bills
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const daily = (await admin.req('GET', `/api/reports/daily?date=${day}`)).body;
const todays = bills.filter(b => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(b.createdAt)) === day);
const sumBills = todays.reduce((n, b) => n + Number(b.totalAmount), 0);
if (Number(daily.totalRevenue) !== sumBills) issues.push(`daily report revenue ${daily.totalRevenue} != sum of today's bills ${sumBills}`);
const byMode = todays.reduce((m, b) => (m[b.paymentMode] = (m[b.paymentMode] || 0) + Number(b.totalAmount), m), {});
for (const mode of ['cash', 'upi', 'card']) if (Number(daily.paymentBreakdown?.[mode] || 0) !== (byMode[mode] || 0)) issues.push(`report ${mode} ${daily.paymentBreakdown?.[mode]} != bills ${byMode[mode] || 0}`);
const dupNos = todays.map(b => b.dailyBillNumber).filter((n, i, a) => a.indexOf(n) !== i);
if (dupNos.length) issues.push(`duplicate daily bill numbers: ${dupNos}`);
// KOTs (new code only)
let kot = null;
if (KOT) {
  const kotIssues = [];
  let jobs = 0;
  for (const o of qaOrders) {
    const k = (await admin.req('GET', `/api/orders/${o._id}/kot`)).body || [];
    jobs += k.length;
    const batches = new Set(o.items.map(i => i.batchNumber)).size;
    const newOnes = k.filter(x => x.kind === 'new').length;
    if (newOnes !== 1 && o.items.length) kotIssues.push(`order #${o.orderNumber}: ${newOnes} NEW KOTs`);
    if (k.filter(x => x.kind === 'additional').length > Math.max(0, (o.batchCount || batches) - 1)) kotIssues.push(`order #${o.orderNumber}: too many ADDITIONAL KOTs`);
  }
  kot = { jobs, issues: kotIssues };
  issues.push(...kotIssues);
}

// ─── speed summary ───────────────────────────────────────────────────────────
const byRoute = {};
metrics.forEach(m => (byRoute[m.route] ||= []).push(m));
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
const speed = Object.entries(byRoute).map(([route, ms]) => {
  const t = ms.map(m => m.ms).sort((a, b) => a - b);
  const errs = ms.filter(m => m.err || m.status >= 500);
  return { route, count: ms.length, p50: Math.round(pct(t, 0.5)), p95: Math.round(pct(t, 0.95)), max: Math.round(t[t.length - 1]), serverErrors: errs.filter(m => m.status >= 500).length, networkErrors: errs.filter(m => m.err && m.err !== 'aborted').length };
}).sort((a, b) => b.count - a.count);
const total = metrics.length;
const all = metrics.map(m => m.ms).sort((a, b) => a - b);
const summary = {
  target: BASE, seconds: Math.round(seconds), staff: 11, requests: total, requestsPerMinute: Math.round(total / (seconds / 60)),
  overall: { p50: Math.round(pct(all, 0.5)), p95: Math.round(pct(all, 0.95)), max: Math.round(all[all.length - 1]) },
  orders: { created: qaOrders.length, dineIn: qaOrders.filter(o => o.tableNumber).length, parcels: qaOrders.filter(o => !o.tableNumber).length, billed: [...ledger.values()].filter(e => e.billed).length, cancelled: [...ledger.values()].filter(e => e.cancelled).length },
  editConflictsHandled: events.filter(e => /edit conflict/.test(e)).length,
  serverErrors: metrics.filter(m => m.status >= 500).length,
  chaos, kot, problemsDuringRun: events.filter(e => !/edit conflict/.test(e)), integrityIssues: issues, speed,
};
mkdirSync('e2e/results', { recursive: true });
writeFileSync(`e2e/results/peak-${target}.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, speed: summary.speed.slice(0, 14) }, null, 1));
