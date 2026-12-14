// QA audit helper — READ-ONLY data integrity check of the database. Writes nothing.
//   node scripts/qa-integrity.mjs
import { config } from 'dotenv'; import { createClient } from '@supabase/supabase-js';
config({ path: '.env.local' });
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const all = async (t, sel = '*') => {
  let out = [], from = 0;
  for (;;) {
    const { data, error } = await db.from(t).select(sel).range(from, from + 999);
    if (error) throw new Error(`${t}: ${error.message}`);
    out = out.concat(data);
    if (data.length < 1000) return out;
    from += 1000;
  }
};
const orders = await all('orders', 'id, order_number, status, table_number, total_amount, batch_count');
const items = await all('order_items', 'id, order_id, price, quantity, batch_number, table_number');
const bills = await all('bills', 'id, order_id, subtotal, discount_amount, discount_type, discount_value, gst_rate, gst_amount, total_amount, daily_bill_number, bill_number, created_at, joined_tables');
const billItems = await all('bill_items', 'bill_id, total, price, quantity');
const tables = await all('restaurant_tables', 'table_number, status, current_order_id, merged_into');
const kots = await all('kot_jobs', 'id, order_id, status, kind');
const ids = new Set(orders.map(o => o.id));
const issues = [];
const add = (m) => issues.push(m);

items.filter(i => !ids.has(i.order_id)).forEach(i => add(`order item ${i.id} has no order`));
bills.filter(b => !ids.has(b.order_id)).forEach(b => add(`bill ${b.bill_number} has no order`));
kots.filter(k => k.order_id && !ids.has(k.order_id)).forEach(k => add(`KOT ${k.id} points to a missing order`));
items.filter(i => i.quantity < 1 || Number(i.price) < 0).forEach(i => add(`order item ${i.id} bad qty/price`));

const sumBy = new Map();
items.forEach(i => sumBy.set(i.order_id, (sumBy.get(i.order_id) || 0) + Number(i.price) * i.quantity));
orders.filter(o => o.status !== 'cancelled' && Math.abs(Number(o.total_amount) - (sumBy.get(o.id) || 0)) > 0.01)
  .forEach(o => add(`order #${o.order_number} total ${o.total_amount} != items ${sumBy.get(o.id) || 0}`));
orders.forEach(o => {
  const maxBatch = Math.max(0, ...items.filter(i => i.order_id === o.id).map(i => i.batch_number || 1));
  if (maxBatch > (o.batch_count || 1)) add(`order #${o.order_number} has batch ${maxBatch} > batch_count ${o.batch_count}`);
});

const billByOrder = new Map();
bills.forEach(b => {
  billByOrder.set(b.order_id, (billByOrder.get(b.order_id) || 0) + 1);
  const taxable = Number(b.subtotal) - Number(b.discount_amount);
  const gst = Math.round(taxable * Number(b.gst_rate) / 100);
  if (Number(b.discount_amount) < 0 || taxable < 0) add(`bill ${b.bill_number} discount out of range`);
  if (gst !== Number(b.gst_amount) || taxable + gst !== Number(b.total_amount)) add(`bill ${b.bill_number} maths wrong`);
  const bi = billItems.filter(x => x.bill_id === b.id).reduce((n, x) => n + Number(x.total), 0);
  if (Math.abs(bi - Number(b.subtotal)) > 0.01) add(`bill ${b.bill_number} items ${bi} != subtotal ${b.subtotal}`);
  if (b.discount_type === 'percent' && Number(b.discount_amount) !== Math.round(Number(b.subtotal) * Number(b.discount_value) / 100)) add(`bill ${b.bill_number} % discount wrong`);
  const o = orders.find(x => x.id === b.order_id);
  if (o && o.status !== 'completed') add(`bill ${b.bill_number} for order #${o.order_number} that is ${o.status}`);
});
[...billByOrder].filter(([, n]) => n > 1).forEach(([id]) => add(`order ${id} has more than one bill`));
orders.filter(o => o.status === 'completed' && !billByOrder.has(o.id)).forEach(o => add(`completed order #${o.order_number} has no bill`));

const dayNo = new Map();
bills.forEach(b => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(b.created_at));
  const k = `${day} #${b.daily_bill_number}`;
  dayNo.set(k, (dayNo.get(k) || 0) + 1);
});
[...dayNo].filter(([, n]) => n > 1).forEach(([k]) => add(`daily bill number used twice: ${k}`));

const openByTable = new Map();
orders.filter(o => !['completed', 'cancelled'].includes(o.status) && o.table_number)
  .forEach(o => openByTable.set(o.table_number, [...(openByTable.get(o.table_number) || []), o.order_number]));
[...openByTable].filter(([, l]) => l.length > 1).forEach(([t, l]) => add(`table ${t} has ${l.length} open orders (${l})`));
tables.forEach(t => {
  const o = orders.find(x => x.id === t.current_order_id);
  if (t.current_order_id && !o) add(`table ${t.table_number} points to a missing order`);
  if (o && ['completed', 'cancelled'].includes(o.status)) add(`table ${t.table_number} still holds closed order #${o.order_number}`);
  if (t.status === 'occupied' && !t.current_order_id) add(`table ${t.table_number} occupied without an order`);
  if (t.merged_into && t.status !== 'reserved') add(`table ${t.table_number} merged but ${t.status}`);
  if (t.merged_into && !tables.some(m => m.table_number === t.merged_into)) add(`table ${t.table_number} merged into a missing table`);
  if (o && !['completed', 'cancelled'].includes(o.status) && o.table_number !== t.table_number) add(`table ${t.table_number} holds order of table ${o.table_number}`);
});
[...openByTable].forEach(([tn, l]) => {
  const t = tables.find(x => x.table_number === tn);
  if (t && !t.current_order_id) add(`table ${tn} has open order #${l[0]} but is not linked to it`);
});

console.log(`checked ${orders.length} orders, ${items.length} items, ${bills.length} bills, ${tables.length} tables, ${kots.length} KOTs`);
console.log(issues.length ? `ISSUES (${issues.length}):\n - ${issues.join('\n - ')}` : 'No integrity issues.');
process.exitCode = issues.length ? 1 : 0;
