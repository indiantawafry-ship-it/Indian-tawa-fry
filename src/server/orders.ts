import 'server-only';
import { db, must } from './db';
import { ApiError, isUuid } from './http';
import { toPositiveInt } from './validate';
import type { OrderDoc } from './mappers';
/* eslint-disable @typescript-eslint/no-explicit-any */

export const ACTIVE_EXCLUDED = ['completed', 'cancelled'];
// Statuses staff can set by hand. "completed" only happens through billing.
export const MANUAL_STATUSES = ['pending', 'accepted', 'preparing', 'ready', 'served', 'cancelled'];

export type PricedItem = { menu_item_id: string; name: string; price: number; quantity: number; notes: string };

/**
 * Turns the items a client sent into order lines priced from the menu.
 * The client only chooses WHAT and HOW MANY — names and prices always come from the database.
 */
export async function priceItems(rawItems: unknown, restaurantId: string): Promise<PricedItem[]> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) throw new ApiError(400, 'Add at least one item');
  if (rawItems.length > 100) throw new ApiError(400, 'Too many items in one order');

  const ids = rawItems.map((i: any) => i?.menuItemId || i?.menu || i?._id).filter(isUuid);
  const names = rawItems.map((i: any) => i?.name).filter((n: unknown) => typeof n === 'string' && n);

  const [byIdRows, byNameRows] = await Promise.all([
    ids.length ? db().from('menu_items').select('*').eq('restaurant_id', restaurantId).in('id', ids) : Promise.resolve({ data: [], error: null }),
    names.length ? db().from('menu_items').select('*').eq('restaurant_id', restaurantId).in('name', names) : Promise.resolve({ data: [], error: null }),
  ]);
  const menu = [...(must(byIdRows as any) as any[]), ...(must(byNameRows as any) as any[])];
  const byId = new Map(menu.map(m => [m.id, m]));
  const byName = new Map(menu.map(m => [m.name, m]));

  return rawItems.map((raw: any) => {
    const id = raw?.menuItemId || raw?.menu || raw?._id;
    const menuItem = (id && byId.get(String(id))) || byName.get(raw?.name);
    if (!menuItem) throw new ApiError(400, `"${raw?.name || 'Item'}" is not on the menu`);
    if (!menuItem.available) throw new ApiError(400, `${menuItem.name} is not available right now`);
    const quantity = toPositiveInt(raw.quantity, { min: 1, max: 99 });
    if (!quantity) throw new ApiError(400, `Invalid quantity for ${menuItem.name}`);
    return {
      menu_item_id: menuItem.id,
      name: menuItem.name,
      price: Number(menuItem.price),
      quantity,
      notes: String(raw.notes || '').slice(0, 200),
    };
  });
}

type ItemLine = {
  id?: string;
  menu_item_id: string | null;
  name: string;
  price: number;
  quantity: number;
  notes: string;
  served: boolean;
  added_at: string | null;
  served_at: string | null;
  batch_number: number;
};

/**
 * Waiter edits the items of an open order — batch-aware merge (routes/orders.js PUT /:id).
 * Existing lines keep their served status; extra quantity becomes a NEW batch line, so
 * "Paneer Tikka served (batch 1)" and "Paneer Tikka new (batch 2)" never get mixed up.
 * Reductions remove unserved quantity only, newest batch first.
 */
export async function mergeOrderItems(order: OrderDoc, requested: any[], restaurantId: string) {
  const nextBatch = (order.batchCount || 1) + 1;

  // Desired total quantity per dish (the waiter's cart may list a dish more than once)
  const desiredByName: Record<string, number> = {};
  const sampleByName: Record<string, any> = {};
  requested.forEach(i => {
    const qty = toPositiveInt(i?.quantity, { min: 1, max: 999 });
    if (!i?.name || !qty) return;
    desiredByName[i.name] = (desiredByName[i.name] || 0) + qty;
    if (!sampleByName[i.name] || (i.notes && !sampleByName[i.name].notes)) sampleByName[i.name] = i;
  });

  const currentByName: Record<string, number> = {};
  order.items.forEach(item => {
    currentByName[item.name] = (currentByName[item.name] || 0) + item.quantity;
  });

  // Extra quantity → new batch, priced from the menu
  const additions = Object.keys(desiredByName)
    .filter(name => desiredByName[name] > (currentByName[name] || 0))
    .map(name => ({ ...sampleByName[name], quantity: desiredByName[name] - (currentByName[name] || 0) }));
  const priced = additions.length ? await priceItems(additions, restaurantId) : [];
  const now = new Date().toISOString();
  const newBatchItems: ItemLine[] = priced.map(p => ({
    ...p, served: false, added_at: now, served_at: null, batch_number: nextBatch,
  }));

  // Reductions → take quantity off unserved lines, newest batch first
  let items: ItemLine[] = order.items.map(i => ({
    id: i._id,
    menu_item_id: i.menuItemId,
    name: i.name,
    price: i.price,
    quantity: i.quantity,
    notes: i.notes,
    served: i.served,
    added_at: i.addedAt,
    served_at: i.servedAt,
    batch_number: i.batchNumber || 1,
  }));
  const removed: RemovedLine[] = [];
  Object.keys(currentByName).forEach(name => {
    let toRemove = currentByName[name] - (desiredByName[name] || 0);
    if (toRemove <= 0) return;
    items = items
      .sort((a, b) => (b.batch_number || 1) - (a.batch_number || 1))
      .map(item => {
        if (item.name !== name || item.served || toRemove <= 0) return item;
        const take = Math.min(item.quantity, toRemove);
        toRemove -= take;
        removed.push({ name, quantity: take, price: item.price, served: false });
        return item.quantity - take > 0 ? { ...item, quantity: item.quantity - take } : null;
      })
      .filter(Boolean) as ItemLine[];
    if (toRemove > 0) {
      throw new ApiError(400, `${name} has already been served and can't be reduced further`);
    }
  });
  items.sort((a, b) => (a.batch_number || 1) - (b.batch_number || 1));

  return { items: [...items, ...newBatchItems], nextBatch, addedNewBatch: newBatchItems.length > 0, removed: groupRemoved(removed) };
}

export type RemovedLine = { name: string; quantity: number; price: number; served: boolean };

// Same dish, price and served state → one line ("2 × Latte" instead of two "1 × Latte")
function groupRemoved(lines: RemovedLine[]): RemovedLine[] {
  const out: RemovedLine[] = [];
  lines.forEach(l => {
    const same = out.find(o => o.name === l.name && o.price === l.price && o.served === l.served);
    if (same) same.quantity += l.quantity; else out.push({ ...l });
  });
  return out;
}

const toLines = (order: OrderDoc): ItemLine[] => order.items.map(i => ({
  id: i._id,
  menu_item_id: i.menuItemId,
  name: i.name,
  price: i.price,
  quantity: i.quantity,
  notes: i.notes,
  served: i.served,
  added_at: i.addedAt,
  served_at: i.servedAt,
  batch_number: i.batchNumber || 1,
}));

/**
 * Staff cancel dishes from an open order ("the guest doesn't want the burger any more").
 * Quantity comes off unserved lines first (newest batch first); a dish that was already served
 * can only be cancelled by the admin. The removed quantity never reaches the bill.
 */
export function cancelOrderItems(order: OrderDoc, requested: { name?: unknown; quantity?: unknown }[], { allowServed }: { allowServed: boolean }) {
  const wanted: Record<string, number> = {};
  requested.forEach(r => {
    const qty = toPositiveInt(r?.quantity, { min: 1, max: 999 });
    if (typeof r?.name !== 'string' || !r.name || !qty) return;
    wanted[r.name] = (wanted[r.name] || 0) + qty;
  });
  if (!Object.keys(wanted).length) throw new ApiError(400, 'Choose the dish to cancel');

  let items = toLines(order);
  const removed: RemovedLine[] = [];
  for (const [name, qty] of Object.entries(wanted)) {
    const onOrder = items.filter(i => i.name === name).reduce((n, i) => n + i.quantity, 0);
    if (!onOrder) throw new ApiError(400, `${name} is not on this order`);
    if (qty > onOrder) throw new ApiError(400, `Only ${onOrder} × ${name} on this order`);
    const unserved = items.filter(i => i.name === name && !i.served).reduce((n, i) => n + i.quantity, 0);
    if (qty > unserved && !allowServed) {
      throw new ApiError(403, `${name} has already been served. Only the admin or manager can cancel a served dish.`);
    }
    let left = qty;
    // unserved first, newest batch first; then served (admin)
    const order_ = [...items].sort((a, b) => Number(a.served) - Number(b.served) || (b.batch_number || 1) - (a.batch_number || 1));
    const take = new Map<ItemLine, number>();
    for (const line of order_) {
      if (line.name !== name || left <= 0) continue;
      const t = Math.min(line.quantity, left);
      left -= t;
      take.set(line, t);
      removed.push({ name, quantity: t, price: line.price, served: line.served });
    }
    items = items
      .map(line => (take.has(line) ? { ...line, quantity: line.quantity - take.get(line)! } : line))
      .filter(line => line.quantity > 0);
  }
  return { items, removed: groupRemoved(removed) };
}

// ─── Merged tables: which table each dish is for ─────────────────────────────
// Merged tables share one order (on the main table). order_items.table_number remembers the
// table a dish was ordered for (null = the main table), so the kitchen knows where to serve it.
// edit_order rewrites every line, so the tags are put back after each edit.

/** The table an order should go on, and the table the dishes are for. */
export async function resolveOrderTable(restaurantId: string, tableNumber: number) {
  const t = must(await db().from('restaurant_tables').select('id, table_number, merged_into')
    .eq('restaurant_id', restaurantId).eq('table_number', tableNumber).maybeSingle()) as any;
  if (!t || !t.merged_into) return { mainTable: tableNumber, forTable: null as number | null };
  return { mainTable: Number(t.merged_into), forTable: tableNumber };
}

/** Checks that `forTable` is the order's own table or one merged into it. */
export async function checkForTable(restaurantId: string, mainTable: number | null, forTable: unknown) {
  const n = toPositiveInt(forTable, { min: 1, max: 9999 });
  if (!n || !mainTable || n === mainTable) return null;
  const t = must(await db().from('restaurant_tables').select('merged_into')
    .eq('restaurant_id', restaurantId).eq('table_number', n).maybeSingle()) as any;
  if (!t || Number(t.merged_into) !== mainTable) throw new ApiError(400, 'That table is not merged with this order\'s table');
  return n;
}

/** Puts the per-dish table tags back after edit_order, and tags a new batch for `forTable`. */
export async function restoreItemTables(orderId: string, before: OrderDoc['items'], tagBatch?: { batch: number; forTable: number | null }) {
  const byTable = new Map<number, string[]>();
  before.forEach(i => {
    if (i.tableNumber) byTable.set(i.tableNumber, [...(byTable.get(i.tableNumber) || []), i._id]);
  });
  for (const [table, ids] of byTable) {
    const { error } = await db().from('order_items').update({ table_number: table }).eq('order_id', orderId).in('id', ids);
    if (error) console.error('Could not keep the dish tables:', error.message);
  }
  if (tagBatch?.forTable) {
    const { error } = await db().from('order_items').update({ table_number: tagBatch.forTable })
      .eq('order_id', orderId).eq('batch_number', tagBatch.batch).is('table_number', null);
    if (error) console.error('Could not tag the dishes with their table:', error.message);
  }
}

/** Tables merged into each main table right now: { 102: [1101], ... } */
export async function joinedTablesByMain(restaurantId: string): Promise<Map<number, number[]>> {
  const rows = must(await db().from('restaurant_tables').select('table_number, merged_into')
    .eq('restaurant_id', restaurantId).not('merged_into', 'is', null).order('table_number')) as any[];
  const map = new Map<number, number[]>();
  rows.forEach(r => map.set(Number(r.merged_into), [...(map.get(Number(r.merged_into)) || []), Number(r.table_number)]));
  return map;
}
