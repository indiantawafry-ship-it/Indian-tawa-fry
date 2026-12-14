// QA audit helper: removes ONLY the test data the QA suite created on the shared database.
// Test data is recognised by: orders placed by a "QA ..." account or with "QA-TEST" in the notes /
// guest name, and discount days whose name/reason contains "QA-TEST".
//   node scripts/qa-cleanup.mjs           show what would be removed
//   node scripts/qa-cleanup.mjs --apply   remove it
import { config } from 'dotenv'; import { createClient } from '@supabase/supabase-js';
config({ path: '.env.local' });
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const apply = process.argv.includes('--apply');
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

const orders = must(await db.from('orders').select('id, order_number, status, table_number, waiter_name, notes, customer_name')
  .or('waiter_name.ilike.QA %,notes.ilike.%QA-TEST%,customer_name.ilike.%QA-TEST%'));
const ids = orders.map(o => o.id);
const bills = ids.length ? must(await db.from('bills').select('id, bill_number, daily_bill_number').in('order_id', ids)) : [];
const kots = must(await db.from('kot_jobs').select('id, order_id, payload'))
  .filter(k => ids.includes(k.order_id) || /^QA /.test(k.payload?.by || '') || /^QA /.test(k.payload?.captain || ''));
const days = must(await db.from('discount_days').select('id, reason').ilike('reason', '%QA-TEST%'));
const qaTables = must(await db.from('restaurant_tables').select('id, table_number, status, current_order_id, merged_into'))
  .filter(t => (t.current_order_id && ids.includes(t.current_order_id)) || (t.table_number >= 1601 && t.table_number <= 1604 && t.status !== 'available' && !t.current_order_id));

console.log(`QA orders: ${orders.length} (${orders.map(o => '#' + o.order_number).join(' ')})`);
console.log(`QA bills: ${bills.length} (daily nos ${bills.map(b => b.daily_bill_number).join(',')})`);
console.log(`QA KOT jobs: ${kots.length} · discount days: ${days.length} · tables to free: ${qaTables.map(t => t.table_number).join(',') || '-'}`);
if (!apply) { console.log('Dry run. Add --apply to remove.'); process.exit(0); }

if (qaTables.length) must(await db.from('restaurant_tables').update({ status: 'available', current_order_id: null, merged_into: null, customer_count: 0, bill_requested: false }).in('id', qaTables.map(t => t.id)));
if (kots.length) must(await db.from('kot_jobs').delete().in('id', kots.map(k => k.id)));
if (bills.length) must(await db.from('bills').delete().in('id', bills.map(b => b.id)));
if (ids.length) must(await db.from('orders').delete().in('id', ids));
if (days.length) must(await db.from('discount_days').delete().in('id', days.map(d => d.id)));
console.log('Removed.');
