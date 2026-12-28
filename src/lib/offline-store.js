'use client';

// Offline Billing on the manager PC: what it needs with no internet, kept in this browser's
// IndexedDB (it survives closing the browser / restarting the PC):
//   kv    : menu, categories, restaurant details, tables (saved while online), the OFF counter
//   bills : bills made offline, until they are uploaded (and a short history after)
//   orders: captain's offline order pad (phone): tables and rounds, never uploaded

const DB_NAME = 'itf-offline';
const DB_VERSION = 2;
export const OFFLINE_PREFIX = 'OFF-';

let dbPromise = null;
function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('bills')) db.createObjectStore('bills', { keyPath: 'clientId' });
        if (!db.objectStoreNames.contains('orders')) db.createObjectStore('orders', { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        // Another tab needs a newer version, or the phone closed the storage: open it again next time
        db.onversionchange = () => { db.close(); dbPromise = null; };
        db.onclose = () => { dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => { dbPromise = null; reject(req.error); };
    });
  }
  return dbPromise;
}

async function run(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    let result;
    Promise.resolve(fn(tx.objectStore(store))).then(r => { result = r; }).catch(reject);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

export const kvGet = (key) => run('kv', 'readonly', s => req(s.get(key)));
export const kvSet = (key, value) => run('kv', 'readwrite', s => req(s.put(value, key)));

export const putBill = (bill) => run('bills', 'readwrite', s => req(s.put(bill)));
export const listBills = async () => {
  const all = await run('bills', 'readonly', s => req(s.getAll()));
  return (all || []).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};
// Waiting to upload (a bill cancelled on this PC before uploading is never sent)
export const pendingBills = async () => (await listBills()).filter(b => b.status === 'pending' || b.status === 'failed').reverse();

// Copy of the running orders, saved while online (each change + every minute), so offline
// screens still show what every table ordered before the internet went.
//   { at: ISO time of the copy, orders: [...] }
export async function saveLiveOrders() {
  try {
    const r = await fetch('/api/orders?active=true', { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) return false;
    const list = await r.json();
    const orders = list
      .filter(o => !['completed', 'cancelled', 'awaiting'].includes(o.status))
      .map(o => ({
        _id: o._id, orderNumber: o.orderNumber, orderType: o.orderType, tableNumber: o.tableNumber,
        joinedTables: o.joinedTables || [], takeawayToken: o.takeawayToken || '', customerName: o.customerName || '',
        waiterName: o.waiterName || '', locked: Boolean(o.locked), status: o.status, totalAmount: o.totalAmount, createdAt: o.createdAt,
        items: (o.items || []).map(i => ({
          _id: i._id, menuItemId: i.menuItemId, name: i.name, price: Number(i.price), quantity: i.quantity,
          served: Boolean(i.served), ready: Boolean(i.ready), started: i.started ?? null, batchNumber: i.batchNumber, tableNumber: i.tableNumber ?? null,
        })),
      }));
    await kvSet('liveOrders', { at: new Date().toISOString(), orders });
    return true;
  } catch {
    return false;
  }
}
export const getLiveOrders = async () => (await kvGet('liveOrders')) || { at: null, orders: [] };

// Kitchen tablet: the last orders it had online ({ at, orders }, no guest phone numbers) and the
// Start / Ready taps not sent yet (see lib/kitchen-taps.js)
export const saveKitchenOrders = (at, orders) => kvSet('kitchenOrders', { at, orders: orders.map(o => ({ ...o, customerPhone: '' })) });
export const getKitchenOrders = async () => (await kvGet('kitchenOrders')) || { at: null, orders: [] };
export const saveKitchenTaps = (taps) => kvSet('kitchenTaps', taps);
export const getKitchenTaps = async () => (await kvGet('kitchenTaps')) || {};

// Where a live order's dish stands (as of the copy)
export const liveDishState = (o, i) => (i.served ? 'served' : i.ready ? 'ready'
  : (i.started ?? !['pending', 'accepted'].includes(o.status)) ? 'cooking' : 'waiting');

// Captain's offline order pad (phone only, never uploaded)
export const putOrder = (order) => run('orders', 'readwrite', s => req(s.put(order)));
export const deleteOrder = (id) => run('orders', 'readwrite', s => req(s.delete(id)));
export const listOrders = async () => {
  const all = await run('orders', 'readonly', s => req(s.getAll()));
  return (all || []).sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
};

// Captain: send a table's offline order (not billed by the manager) to the live POS, as served.
// Returns the live order, or throws with the server's message.
export async function sendOrderToPos(order, { force = false } = {}) {
  const items = [];
  order.rounds.forEach(r => r.items.forEach(i => items.push({ menuItemId: i.menuItemId, name: i.name, price: i.price, quantity: i.quantity })));
  const notes = order.rounds.filter(r => r.note).map(r => `R${r.n}: ${r.note}`).join(' · ');
  const res = await fetch('/api/orders/offline', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId: order.id, tableNumber: order.tableNumber, place: order.place, createdAt: order.createdAt, items, notes,
      // the online order this table already had: the dishes are added to that same order
      linkedOrderId: order.linkedOrderId || null,
      force,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.message || `Could not send (${res.status})`), { code: data.code });
  await putOrder({ ...order, status: 'sent', sentAt: new Date().toISOString(), liveOrderNumber: data.order?.orderNumber ?? null, updatedAt: new Date().toISOString() });
  return data; // { order, separate }
}

// Next offline bill number on this PC: OFF-1, OFF-2, ... (read + write in one transaction)
export const nextOfflineRef = () => run('kv', 'readwrite', async (s) => {
  const n = (Number(await req(s.get('offCounter'))) || 0) + 1;
  await req(s.put(n, 'offCounter'));
  return `${OFFLINE_PREFIX}${n}`;
});

// Keep only the last 200 uploaded bills (pending ones are never removed)
export async function trimHistory() {
  const done = (await listBills()).filter(b => b.status === 'uploaded');
  const extra = done.slice(200);
  if (extra.length) await run('bills', 'readwrite', s => Promise.all(extra.map(b => req(s.delete(b.clientId)))));
}

// Save what billing needs while online. Returns true when everything was saved.
export async function refreshOfflineData() {
  const get = async (url) => { const r = await fetch(url, { credentials: 'same-origin' }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
  try {
    const [menu, categories, restaurant, tables] = await Promise.all([get('/api/menu'), get('/api/categories'), get('/api/restaurant'), get('/api/tables')]);
    await Promise.all([
      kvSet('menu', menu.filter(m => m.available !== false).map(m => ({ _id: m._id, name: m.name, category: m.category, price: m.price, isVeg: m.isVeg, code: m.code || '' }))),
      kvSet('categories', categories.map(c => ({ name: c.name, sortOrder: c.sortOrder ?? 0 }))),
      kvSet('restaurant', restaurant),
      kvSet('tables', tables.map(t => ({ tableNumber: t.tableNumber, section: t.section }))),
      kvSet('cachedAt', new Date().toISOString()),
    ]);
    return true;
  } catch {
    return false;
  }
}

// Upload waiting bills, one at a time, oldest first. Only one upload run at a time.
let syncing = null;
export function syncPendingBills() {
  if (!syncing) syncing = doSync().finally(() => { syncing = null; });
  return syncing;
}
async function doSync() {
  let uploaded = 0;
  for (const bill of await pendingBills()) {
    let res;
    try {
      res = await fetch('/api/bills/offline', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: bill.clientId,
          offlineRef: bill.offlineRef,
          createdAt: bill.createdAt,
          paymentMode: bill.paymentMode,
          place: bill.place,
          items: bill.items.map(i => ({ menuItemId: i.menuItemId, name: i.name, price: i.price, quantity: i.quantity })),
          discount: bill.discount || null,
          noGst: Boolean(bill.noGst),
          // the table's online order this bill closes (picked from "Running orders")
          linkedOrderId: bill.linkedOrderId || null,
          force: Boolean(bill.force),
        }),
      });
    } catch {
      break; // still offline: try again later
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.bill) {
      await putBill({ ...bill, status: 'uploaded', error: '', uploadedAt: new Date().toISOString(), serverBillNumber: data.bill.dailyBillNumber ?? data.bill.billNumber });
      uploaded += 1;
    } else if (res.status === 409 && data.code === 'OFFLINE_CONFLICT') {
      // Not sure the bill covers the online order: never guess, the manager decides
      await putBill({ ...bill, status: 'conflict', error: data.message || 'Check this bill' });
    } else if (res.status === 401 || res.status === 403 || res.status >= 500) {
      // Logged out, or the server is having trouble: keep it waiting, try again later
      await putBill({ ...bill, error: data.message || `Upload failed (${res.status})` });
      break;
    } else {
      await putBill({ ...bill, status: 'failed', error: data.message || `Upload refused (${res.status})` });
    }
  }
  if (uploaded) await trimHistory();
  return uploaded;
}
